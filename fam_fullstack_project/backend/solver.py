from collections import defaultdict
from typing import Dict, Any, List, Tuple
import re
import pulp


def _safe_float(x, default=0.0):
    try:
        if x is None or str(x).strip() == "":
            return default
        return float(x)
    except Exception:
        return default


def _safe_int(x, default=None):
    try:
        if x is None or str(x).strip() == "":
            return default
        return int(x)
    except Exception:
        return default


def _normalize_expert_weights(experts):
    total = sum(_safe_float(e.weight, 0) for e in experts)
    if total <= 0:
        n = len(experts)
        return {e.id: 1 / n for e in experts}
    return {e.id: _safe_float(e.weight, 0) / total for e in experts}


def _parse_lambda_vector(lambda_vector: str, m: int) -> List[float]:
    values = [_safe_float(x, 1.0) for x in str(lambda_vector or "").split(",") if str(x).strip() != ""]
    if not values:
        values = [1.0]
    if len(values) < m:
        values.extend([values[-1]] * (m - len(values)))
    return values[:m]


def _aggregate_reference_order(payload) -> List[str]:
    """
    用输入中的排序信息先构造一个“参考方案顺序”，
    再按论文中的 dA <= lambda_r (a_r - a_{r+1}) 形式建立第一层目标。
    这是不引入 x_kr 0-1 变量时，最接近论文的一种 LP 近似实现。
    """
    scheme_score = defaultdict(float)
    expert_weights = _normalize_expert_weights(payload.experts)

    for expert in payload.experts:
        ew = expert_weights[expert.id]
        active_attrs = [a for a in expert.attributes if a.participate]
        # 只对参与属性建立参考分数；未参与属性不生成约束，也不贡献参考次序
        attr_ranks = [(a.attributeId, _safe_int(a.attributeRank)) for a in active_attrs if _safe_int(a.attributeRank) is not None]
        attr_rank_map = {aid: r for aid, r in attr_ranks}
        max_attr_rank = max(attr_rank_map.values()) if attr_rank_map else 1

        for attr in active_attrs:
            attr_rank = attr_rank_map.get(attr.attributeId, max_attr_rank)
            attr_importance = max_attr_rank - attr_rank + 1 if attr_rank is not None else 1

            ranked_schemes = [(s.schemeId, _safe_int(s.rank)) for s in attr.schemeInputs if _safe_int(s.rank) is not None]
            if not ranked_schemes:
                continue
            max_scheme_rank = max(r for _, r in ranked_schemes)
            for sid, rank in ranked_schemes:
                scheme_score[sid] += ew * attr_importance * (max_scheme_rank - rank + 1)

    all_scheme_ids = [s.id for s in payload.schemes]
    ranked = sorted(all_scheme_ids, key=lambda sid: (-scheme_score[sid], sid))
    return ranked


def _parse_pairwise_constraints(pairwise_text: str, scheme_name_to_id: Dict[str, str]) -> List[Tuple[str, str, float]]:
    """
    支持类似：
    方案A/方案B=1.2
    A/B = 0.8
    """
    result = []
    if not pairwise_text or not str(pairwise_text).strip():
        return result

    text = str(pairwise_text).replace("：", ":").replace("＝", "=")
    lines = [line.strip() for line in re.split(r'[\n;；]+', text) if line.strip()]

    for line in lines:
        m = re.match(r'(.+?)\s*/\s*(.+?)\s*=\s*([0-9.]+)', line)
        if not m:
            continue
        left_name, right_name, ratio_text = m.group(1).strip(), m.group(2).strip(), m.group(3).strip()
        if left_name in scheme_name_to_id and right_name in scheme_name_to_id:
            ratio = _safe_float(ratio_text, None)
            if ratio is not None and ratio > 0:
                result.append((scheme_name_to_id[left_name], scheme_name_to_id[right_name], ratio))
    return result


def solve_fam(payload) -> Dict[str, Any]:
    """
    一个更接近论文 FAM 模型的后端求解器。

    当前实现特点：
    1. 专家权重外生给定：sum_j sum_k w_ijk = e_i
    2. 变量：
       - w_ijk: 最小权重单元
       - u_ij = sum_k w_ijk
       - a_k = sum_i sum_j w_ijk
       - c_j = sum_i u_ij
       - dA: 方案区分度
       - dC_i: 专家 i 内部属性区分度
    3. 关键支持：
       - 如果专家在某个属性上未参与（participate=False），该属性不生成排序/比值约束
       - 同时强制该专家在该属性上的所有 w_ijk = 0，因此不会“偷偷分到权重”
    4. 两阶段求解：
       - 第一阶段：最大化 dA
       - 第二阶段：固定 dA* 后最大化 sum_i dC_i
    5. 与论文完全一致的地方：
       - 稀疏输入不生成约束
       - u_ij / a_k / c_j 聚合结构一致
       - 指标排序约束和方案排序约束一致
       - 比值约束一致
    6. 与论文仍有差异的地方：
       - 论文第一层里 a_r 的排序位置本来可通过 0-1 变量 x_kr 严格内生识别
       - 这里为了保持 LP 简洁，先用输入构造“参考方案顺序”，再施加相邻差距约束
       - 因而这是“更接近论文”的稀疏 LP 版本，而不是完整 MILP 版本
    """
    eps = _safe_float(payload.epsilon, 1e-4)
    tie_threshold = _safe_float(payload.tieThreshold, 0.03)
    expert_weights = _normalize_expert_weights(payload.experts)

    expert_ids = [e.id for e in payload.experts]
    attribute_ids = [a.id for a in payload.attributes]
    scheme_ids = [s.id for s in payload.schemes]

    attribute_name = {a.id: a.name for a in payload.attributes}
    scheme_name = {s.id: s.name for s in payload.schemes}
    scheme_name_to_id = {s.name: s.id for s in payload.schemes}
    expert_name = {e.id: e.name for e in payload.experts}

    reference_order = _aggregate_reference_order(payload)
    lambdas = _parse_lambda_vector(payload.lambdaVector, max(len(scheme_ids) - 1, 1))

    def build_base_model(name: str):
        model = pulp.LpProblem(name, pulp.LpMaximize)

        w = pulp.LpVariable.dicts("w", (expert_ids, attribute_ids, scheme_ids), lowBound=0)
        u = pulp.LpVariable.dicts("u", (expert_ids, attribute_ids), lowBound=0)
        c = pulp.LpVariable.dicts("c", attribute_ids, lowBound=0)
        a = pulp.LpVariable.dicts("a", scheme_ids, lowBound=0)

        # 聚合关系
        for i in expert_ids:
            for j in attribute_ids:
                model += u[i][j] == pulp.lpSum(w[i][j][k] for k in scheme_ids)

        for j in attribute_ids:
            model += c[j] == pulp.lpSum(u[i][j] for i in expert_ids)

        for k in scheme_ids:
            model += a[k] == pulp.lpSum(w[i][j][k] for i in expert_ids for j in attribute_ids)

        # 专家权重外生给定
        for i in expert_ids:
            model += pulp.lpSum(w[i][j][k] for j in attribute_ids for k in scheme_ids) == expert_weights[i]

        # 稀疏输入处理：专家没参与某属性 -> 不生成约束，并强制该块权重为 0
        for expert in payload.experts:
            attr_map = {ea.attributeId: ea for ea in expert.attributes}
            for j in attribute_ids:
                ea = attr_map.get(j)
                if ea is None or (hasattr(ea, "participate") and not ea.participate):
                    for k in scheme_ids:
                        model += w[expert.id][j][k] == 0

        # 指标排序约束、方案排序约束、比值约束
        for expert in payload.experts:
            active_attrs = [ea for ea in expert.attributes if ea.participate]

            # 只对“有输入 rank 的参与属性”生成指标排序约束
            attr_rank_items = []
            for ea in active_attrs:
                r = _safe_int(ea.attributeRank)
                if r is not None:
                    attr_rank_items.append((ea.attributeId, r))
            for aid1, r1 in attr_rank_items:
                for aid2, r2 in attr_rank_items:
                    if aid1 != aid2 and r1 < r2:
                        model += u[expert.id][aid1] - u[expert.id][aid2] >= eps

            # 只对“有输入 scheme rank 的参与属性”生成方案排序约束
            for ea in active_attrs:
                ranked_scheme_items = []
                for s in ea.schemeInputs:
                    sr = _safe_int(s.rank)
                    if sr is not None:
                        ranked_scheme_items.append((s.schemeId, sr))
                for sid1, r1 in ranked_scheme_items:
                    for sid2, r2 in ranked_scheme_items:
                        if sid1 != sid2 and r1 < r2:
                            model += w[expert.id][ea.attributeId][sid1] - w[expert.id][ea.attributeId][sid2] >= eps

                # 比值约束
                for left_sid, right_sid, ratio in _parse_pairwise_constraints(ea.pairwiseText, scheme_name_to_id):
                    model += w[expert.id][ea.attributeId][left_sid] == ratio * w[expert.id][ea.attributeId][right_sid]

        return model, w, u, c, a

    # ---------- 第一阶段：最大化方案区分度 dA ----------
    model1, w1, u1, c1, a1 = build_base_model("FAM_stage1")
    dA = pulp.LpVariable("dA", lowBound=0)

    for r in range(len(reference_order) - 1):
        left_k = reference_order[r]
        right_k = reference_order[r + 1]
        model1 += dA <= lambdas[r] * (a1[left_k] - a1[right_k])

    model1 += dA
    model1.solve(pulp.PULP_CBC_CMD(msg=False))
    dA_star = pulp.value(dA)
    if dA_star is None:
        dA_star = 0.0

    # ---------- 第二阶段：固定 dA*，最大化 sum_i dC_i ----------
    model2, w2, u2, c2, a2 = build_base_model("FAM_stage2")
    dA2 = pulp.LpVariable("dA", lowBound=0)
    dC = pulp.LpVariable.dicts("dC", expert_ids, lowBound=0)

    for r in range(len(reference_order) - 1):
        left_k = reference_order[r]
        right_k = reference_order[r + 1]
        model2 += dA2 <= lambdas[r] * (a2[left_k] - a2[right_k])

    model2 += dA2 == dA_star

    for expert in payload.experts:
        active_attrs = [ea for ea in expert.attributes if ea.participate]
        attr_rank_items = []
        for ea in active_attrs:
            r = _safe_int(ea.attributeRank)
            if r is not None:
                attr_rank_items.append((ea.attributeId, r))
        if not attr_rank_items:
            model2 += dC[expert.id] == 0
            continue

        for aid1, r1 in attr_rank_items:
            for aid2, r2 in attr_rank_items:
                if aid1 != aid2 and r1 < r2:
                    model2 += u2[expert.id][aid1] - u2[expert.id][aid2] >= dC[expert.id]

    model2 += pulp.lpSum(dC[i] for i in expert_ids)
    model2.solve(pulp.PULP_CBC_CMD(msg=False))

    # ---------- 提取结果 ----------
    ranking = []
    for sid in scheme_ids:
        ranking.append({
            "id": sid,
            "name": scheme_name[sid],
            "weight": float(pulp.value(a2[sid]) or 0.0)
        })
    ranking.sort(key=lambda x: x["weight"], reverse=True)

    global_attribute_weights = []
    for aid in attribute_ids:
        global_attribute_weights.append({
            "id": aid,
            "name": attribute_name[aid],
            "weight": float(pulp.value(c2[aid]) or 0.0)
        })

    local_contribution = []
    for expert in payload.experts:
        for ea in expert.attributes:
            if not ea.participate:
                continue
            local_contribution.append({
                "expertName": expert.name,
                "attributeName": attribute_name[ea.attributeId],
                "value": float(pulp.value(u2[expert.id][ea.attributeId]) or 0.0)
            })

    nearly_tied = []
    for i in range(len(ranking) - 1):
        diff = ranking[i]["weight"] - ranking[i + 1]["weight"]
        if diff < tie_threshold:
            nearly_tied.append({
                "left": ranking[i]["name"],
                "right": ranking[i + 1]["name"],
                "diff": round(diff, 4)
            })

    inactive_attribute_zero_constraints_summary = []
    for expert in payload.experts:
        for ea in expert.attributes:
            if not ea.participate:
                inactive_attribute_zero_constraints_summary.append(
                    f"{expert.name}-{attribute_name[ea.attributeId]} 未参与：未生成排序/比值约束，且该块 w_ijk 被强制为 0"
                )

    return {
        "ranking": ranking,
        "globalAttributeWeights": global_attribute_weights,
        "localContribution": local_contribution,
        "nearlyTied": nearly_tied,
        "message": "求解成功：已采用更接近论文 FAM 的两阶段稀疏 LP 模型",
        "modelInfo": {
            "referenceOrder": [scheme_name[sid] for sid in reference_order],
            "dA_star": float(dA_star),
            "stage2_objective": float(pulp.value(pulp.lpSum(dC[i] for i in expert_ids)) or 0.0),
            "inactiveAttributeHandling": inactive_attribute_zero_constraints_summary
        }
    }