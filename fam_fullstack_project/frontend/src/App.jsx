import React, { useMemo, useRef, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, PieChart, Pie, Cell } from 'recharts';
import { parseFile, parseJsonText } from './utils/importers';
import { initialExperts, sampleData } from './utils/sampleData';
import { solveFam } from './services/api';

const pieColors = ['#4f46e5', '#0284c7', '#16a34a', '#d97706', '#dc2626', '#7c3aed'];

function normalizeWeights(experts) {
  const sum = experts.reduce((acc, e) => acc + (Number(e.weight) || 0), 0);
  if (sum <= 0) return experts.map((e) => ({ ...e, normalizedWeight: 1 / experts.length }));
  return experts.map((e) => ({ ...e, normalizedWeight: (Number(e.weight) || 0) / sum }));
}

function calcPreview(data, threshold) {
  const experts = normalizeWeights(data.experts);
  const attrIds = data.attributes.map((a) => a.id);
  const schemeIds = data.schemes.map((s) => s.id);
  const attrWeightTotals = Object.fromEntries(attrIds.map((id) => [id, 0]));
  const schemeWeightTotals = Object.fromEntries(schemeIds.map((id) => [id, 0]));
  const localContribution = [];

  experts.forEach((expert) => {
    const activeAttrs = expert.attributes.filter((a) => a.participate);
    const rawAttrScores = activeAttrs.map((a) => {
      const rank = Number(a.attributeRank);
      const score = rank > 0 ? activeAttrs.length - rank + 1 : 0;
      return { attributeId: a.attributeId, score };
    });
    const attrScoreSum = rawAttrScores.reduce((acc, r) => acc + r.score, 0) || 1;

    activeAttrs.forEach((attr) => {
      const attrRaw = rawAttrScores.find((r) => r.attributeId === attr.attributeId)?.score || 0;
      const attrWeight = expert.normalizedWeight * (attrRaw / attrScoreSum || 0);
      attrWeightTotals[attr.attributeId] += attrWeight;

      const rankedSchemes = attr.schemeInputs.filter((s) => String(s.rank).trim() !== '');
      const rawSchemeScores = rankedSchemes.map((s) => {
        const rank = Number(s.rank);
        const score = rank > 0 ? rankedSchemes.length - rank + 1 : 0;
        return { schemeId: s.schemeId, score };
      });
      const schemeScoreSum = rawSchemeScores.reduce((acc, r) => acc + r.score, 0) || 1;

      let expertAttrContribution = 0;
      rankedSchemes.forEach((item) => {
        const schemeRaw = rawSchemeScores.find((r) => r.schemeId === item.schemeId)?.score || 0;
        const contribution = attrWeight * (schemeRaw / schemeScoreSum || 0);
        schemeWeightTotals[item.schemeId] += contribution;
        expertAttrContribution += contribution;
      });

      localContribution.push({
        expertName: expert.name,
        attributeName: data.attributes.find((a) => a.id === attr.attributeId)?.name || '',
        value: expertAttrContribution
      });
    });
  });

  const ranking = data.schemes
    .map((s) => ({ id: s.id, name: s.name, weight: schemeWeightTotals[s.id] || 0 }))
    .sort((a, b) => b.weight - a.weight);

  const nearlyTied = [];
  for (let i = 0; i < ranking.length - 1; i++) {
    const diff = ranking[i].weight - ranking[i + 1].weight;
    if (diff < threshold) {
      nearlyTied.push({
        left: ranking[i].name,
        right: ranking[i + 1].name,
        diff: Number(diff.toFixed(4))
      });
    }
  }

  return {
    ranking,
    globalAttributeWeights: data.attributes.map((a) => ({
      id: a.id,
      name: a.name,
      weight: attrWeightTotals[a.id] || 0
    })),
    localContribution,
    nearlyTied
  };
}

function SectionCard({ title, children, className = '' }) {
  return (
    <div className={`rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 ${className}`}>
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </div>
  );
}

export default function App() {
  const [projectName, setProjectName] = useState('FAM 多属性决策网页计算器');
  const [expertCount, setExpertCount] = useState(3);
  const [attributeCount, setAttributeCount] = useState(3);
  const [schemeCount, setSchemeCount] = useState(4);
  const [epsilon, setEpsilon] = useState('0.0001');
  const [alpha, setAlpha] = useState('1');
  const [beta, setBeta] = useState('1');
  const [zTolerance, setZTolerance] = useState('0.00001');
  const [bigM, setBigM] = useState('1');
  const [lambdaVector, setLambdaVector] = useState('1,1,1');
  const [tieThreshold, setTieThreshold] = useState(0.03);
  const [jsonText, setJsonText] = useState('');
  const [data, setData] = useState(sampleData());
  const [backendResult, setBackendResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const fileRef = useRef(null);

  const previewResult = useMemo(() => calcPreview(data, Number(tieThreshold) || 0.03), [data, tieThreshold]);
  const displayed = backendResult || previewResult;

  const rebuild = () => {
    const next = initialExperts(Number(expertCount), Number(attributeCount), Number(schemeCount));
    setData(next);
    setBackendResult(null);
  };

  const loadSample = () => {
    const next = sampleData();
    setExpertCount(next.experts.length);
    setAttributeCount(next.attributes.length);
    setSchemeCount(next.schemes.length);
    setData(next);
    setBackendResult(null);
  };

  const applyImportedData = (payload) => {
    if (!payload?.experts || !payload?.attributes || !payload?.schemes) {
      alert('导入失败：至少要包含 experts、attributes、schemes 三个字段。');
      return;
    }
    setProjectName(payload.projectName || 'FAM 多属性决策网页计算器');
    setExpertCount(payload.experts.length);
    setAttributeCount(payload.attributes.length);
    setSchemeCount(payload.schemes.length);
    setData({ experts: payload.experts, attributes: payload.attributes, schemes: payload.schemes });
    setBackendResult(null);
  };

  const handleImportJson = () => {
    try {
      applyImportedData(parseJsonText(jsonText));
    } catch {
      alert('JSON 格式不正确。');
    }
  };

  const handleFileImport = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const payload = await parseFile(file);
      applyImportedData(payload);
      if (file.name.toLowerCase().endsWith('.json')) {
        setJsonText(JSON.stringify(payload, null, 2));
      }
    } catch (err) {
      alert(err.message);
    }
  };

  const updateExpert = (expertId, patch) => {
    setData((prev) => ({
      ...prev,
      experts: prev.experts.map((e) => (e.id === expertId ? { ...e, ...patch } : e))
    }));
  };

  const updateAttributeName = (attributeId, name) => {
    setData((prev) => ({
      ...prev,
      attributes: prev.attributes.map((a) => (a.id === attributeId ? { ...a, name } : a))
    }));
  };

  const updateSchemeName = (schemeId, name) => {
    setData((prev) => ({
      ...prev,
      schemes: prev.schemes.map((s) => (s.id === schemeId ? { ...s, name } : s))
    }));
  };

  const updateExpertAttribute = (expertId, attributeId, patch) => {
    setData((prev) => ({
      ...prev,
      experts: prev.experts.map((e) => {
        if (e.id !== expertId) return e;
        return {
          ...e,
          attributes: e.attributes.map((a) => (a.attributeId === attributeId ? { ...a, ...patch } : a))
        };
      })
    }));
  };

  const updateSchemeInput = (expertId, attributeId, schemeId, patch) => {
    setData((prev) => ({
      ...prev,
      experts: prev.experts.map((e) => {
        if (e.id !== expertId) return e;
        return {
          ...e,
          attributes: e.attributes.map((a) => {
            if (a.attributeId !== attributeId) return a;
            return {
              ...a,
              schemeInputs: a.schemeInputs.map((s) => (s.schemeId === schemeId ? { ...s, ...patch } : s))
            };
          })
        };
      })
    }));
  };

  const buildPayload = () => ({
    projectName,
    epsilon,
    alpha,
    beta,
    zTolerance,
    bigM,
    lambdaVector,
    tieThreshold,
    experts: data.experts,
    attributes: data.attributes,
    schemes: data.schemes
  });

  const exportJson = () => {
    navigator.clipboard.writeText(JSON.stringify(buildPayload(), null, 2));
    alert('已复制当前输入 JSON。');
  };

  const handleSolve = async () => {
    setLoading(true);
    try {
      const result = await solveFam(buildPayload());
      setBackendResult(result);
    } catch (err) {
      alert(`后端求解失败，将继续显示前端预览结果。\n${err.message}`);
      setBackendResult(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 p-6 text-slate-800">
      <div className="mx-auto max-w-7xl space-y-6">
        <SectionCard title="">
          <div className="flex flex-col gap-5 md:flex-row">
            <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-slate-100 ring-1 ring-slate-200">
              <img src="/fam-logo.png" alt="FAM Logo" className="h-full w-full object-contain" />
            </div>
            <div className="flex-1">
              <h1 className="text-5xl font-bold italic text-blue-700">FAM</h1>
              <div className="mt-2 text-2xl font-semibold">专家信息自适应融合多属性决策方法</div>
              <p className="mt-3 max-w-5xl text-base leading-7 text-slate-600">
                适用于多专家、多属性、多方案的综合评价场景。它能够将专家提供的排序、比较和偏好信息转化为统一的权重结构，并输出方案综合得分与排序结果。
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                {['专家共同决策', '属性权重融合', '方案排序输出'].map((tag) => (
                  <span key={tag} className="rounded-full border border-blue-300 px-4 py-2 text-sm font-medium text-blue-700">{tag}</span>
                ))}
              </div>
            </div>
          </div>
        </SectionCard>

        <SectionCard title="FAM 模型框架图">
          <div className="mt-4 overflow-hidden rounded-2xl border bg-slate-50 p-3">
            <img src="/fam-framework.jpg" alt="FAM 模型框架图" className="w-full rounded-xl object-contain" />
          </div>
        </SectionCard>

        <div className="grid gap-6 lg:grid-cols-3">
          <SectionCard title="模块1：项目配置" className="lg:col-span-1">
            <div className="mt-4 space-y-4">
              <label className="block">
                <span className="mb-1 block text-sm font-medium">项目名称</span>
                <input className="w-full rounded-2xl border p-3" value={projectName} onChange={(e) => setProjectName(e.target.value)} />
              </label>
              <div className="grid grid-cols-3 gap-3">
                <label><span className="mb-1 block text-sm">专家数</span><input type="number" min="1" className="w-full rounded-2xl border p-3" value={expertCount} onChange={(e) => setExpertCount(e.target.value)} /></label>
                <label><span className="mb-1 block text-sm">属性数</span><input type="number" min="1" className="w-full rounded-2xl border p-3" value={attributeCount} onChange={(e) => setAttributeCount(e.target.value)} /></label>
                <label><span className="mb-1 block text-sm">方案数</span><input type="number" min="1" className="w-full rounded-2xl border p-3" value={schemeCount} onChange={(e) => setSchemeCount(e.target.value)} /></label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button onClick={rebuild} className="rounded-2xl bg-slate-900 px-4 py-3 text-white">重新生成结构</button>
                <button onClick={loadSample} className="rounded-2xl border px-4 py-3">加载示例数据</button>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="模块2：JSON / Excel 导入" className="lg:col-span-2">
            <div className="mt-4 grid gap-6 md:grid-cols-2">
              <div>
                <div className="mb-2 text-sm font-medium">粘贴 JSON</div>
                <textarea rows={10} className="w-full rounded-2xl border p-3 font-mono text-sm" value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
                <button onClick={handleImportJson} className="mt-3 rounded-2xl bg-blue-600 px-4 py-3 text-white">导入 JSON</button>
              </div>
              <div className="rounded-2xl border border-dashed p-4 text-sm text-slate-600">
                <div className="font-medium text-slate-800">上传 JSON 或 Excel 文件</div>
                <p className="mt-2 leading-6">支持 .json、.xlsx、.xls。Excel 模板建议在 data 工作表 A1 中放完整 JSON；也可按你的项目格式继续扩展解析器。</p>
                <input ref={fileRef} type="file" accept=".json,.xlsx,.xls" onChange={handleFileImport} className="mt-4 block w-full text-sm" />
                <button onClick={() => fileRef.current?.click()} className="mt-3 rounded-2xl border px-4 py-3">选择文件</button>
              </div>
            </div>
          </SectionCard>
        </div>

        <SectionCard title="模块3：名称维护">
          <div className="mt-4 grid gap-6 md:grid-cols-2">
            <div>
              <div className="mb-3 font-medium">属性名称</div>
              <div className="space-y-2">{data.attributes.map((a) => <input key={a.id} className="w-full rounded-2xl border p-3" value={a.name} onChange={(e) => updateAttributeName(a.id, e.target.value)} />)}</div>
            </div>
            <div>
              <div className="mb-3 font-medium">方案名称</div>
              <div className="space-y-2">{data.schemes.map((s) => <input key={s.id} className="w-full rounded-2xl border p-3" value={s.name} onChange={(e) => updateSchemeName(s.id, e.target.value)} />)}</div>
            </div>
          </div>
        </SectionCard>

        <SectionCard title="模块4：专家参与声明与偏好输入">
          <p className="mt-2 text-sm text-slate-600">先声明是否参与某属性评价，再填写该属性下的方案排序。未参与项自动跳过。</p>
          <div className="mt-6 space-y-6">
            {data.experts.map((expert) => (
              <div key={expert.id} className="rounded-3xl border border-slate-200 p-5">
                <div className="grid gap-4 md:grid-cols-3">
                  <label><span className="mb-1 block text-sm font-medium">专家名称</span><input className="w-full rounded-2xl border p-3" value={expert.name} onChange={(e) => updateExpert(expert.id, { name: e.target.value })} /></label>
                  <label><span className="mb-1 block text-sm font-medium">专家权重</span><input type="number" step="0.01" className="w-full rounded-2xl border p-3" value={expert.weight} onChange={(e) => updateExpert(expert.id, { weight: e.target.value })} /></label>
                  <div className="rounded-2xl bg-slate-100 p-3 text-sm text-slate-600">这里可继续扩展：可信度来源、专家类别、备注说明</div>
                </div>
                <div className="mt-5 space-y-4">
                  {expert.attributes.map((attr) => {
                    const attrName = data.attributes.find((a) => a.id === attr.attributeId)?.name || '未命名属性';
                    return (
                      <div key={attr.attributeId} className="rounded-2xl bg-slate-50 p-4">
                        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                          <div><div className="font-medium">{attrName}</div><div className="text-sm text-slate-500">先判断该专家是否熟悉此属性，再决定是否填写。</div></div>
                          <div className="flex items-center gap-3">
                            <span className="text-sm">是否参与</span>
                            <button onClick={() => updateExpertAttribute(expert.id, attr.attributeId, { participate: !attr.participate })} className={`rounded-full px-4 py-2 text-sm ${attr.participate ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-700'}`}>{attr.participate ? '参与' : '不参与'}</button>
                          </div>
                        </div>
                        {attr.participate && (
                          <div className="mt-4 space-y-4">
                            <label className="block max-w-xs">
                              <span className="mb-1 block text-sm">该专家对属性的重要性排序</span>
                              <input type="number" min="1" className="w-full rounded-2xl border p-3" value={attr.attributeRank} onChange={(e) => updateExpertAttribute(expert.id, attr.attributeId, { attributeRank: e.target.value })} />
                            </label>
                            <div className="overflow-x-auto">
                              <table className="min-w-full text-sm">
                                <thead><tr className="text-left text-slate-500"><th className="px-3 py-2">方案</th><th className="px-3 py-2">排序</th><th className="px-3 py-2">可选打分</th><th className="px-3 py-2">备注</th></tr></thead>
                                <tbody>
                                  {attr.schemeInputs.map((item) => {
                                    const schemeName = data.schemes.find((s) => s.id === item.schemeId)?.name || '未命名方案';
                                    return (
                                      <tr key={item.schemeId} className="border-t">
                                        <td className="px-3 py-2">{schemeName}</td>
                                        <td className="px-3 py-2"><input type="number" min="1" className="w-28 rounded-xl border p-2" value={item.rank} onChange={(e) => updateSchemeInput(expert.id, attr.attributeId, item.schemeId, { rank: e.target.value })} /></td>
                                        <td className="px-3 py-2"><input type="number" step="0.01" className="w-28 rounded-xl border p-2" value={item.score} onChange={(e) => updateSchemeInput(expert.id, attr.attributeId, item.schemeId, { score: e.target.value })} /></td>
                                        <td className="px-3 py-2"><input className="w-full rounded-xl border p-2" value={item.note} onChange={(e) => updateSchemeInput(expert.id, attr.attributeId, item.schemeId, { note: e.target.value })} /></td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                            <label className="block"><span className="mb-1 block text-sm">方案相对重要性比值</span><textarea rows={4} className="w-full rounded-2xl border p-3 placeholder:text-slate-400" placeholder={`填写格式示例： 方案A/方案B=1.2;方案A/方案C=1.5  可换行，也可用分号分隔`} value={attr.pairwiseText} onChange={(e) => updateExpertAttribute(expert.id, attr.attributeId, {pairwiseText: e.target.value})}/></label>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </SectionCard>

        <div className="grid gap-6 lg:grid-cols-3">
          <SectionCard title="模块5：求解设置" className="lg:col-span-1">
            <div className="mt-4 space-y-4">
              <label><span className="mb-1 block text-sm">epsilon（替代严格不等式）</span><input className="w-full rounded-2xl border p-3" value={epsilon} onChange={(e) => setEpsilon(e.target.value)} /></label>
              <label><span className="mb-1 block text-sm">alpha（专家差距权重）</span><input className="w-full rounded-2xl border p-3" value={alpha} onChange={(e) => setAlpha(e.target.value)} /></label>
              <label><span className="mb-1 block text-sm">beta（属性差距权重）</span><input className="w-full rounded-2xl border p-3" value={beta} onChange={(e) => setBeta(e.target.value)} /></label>
              <label><span className="mb-1 block text-sm">Z 固定容差</span><input className="w-full rounded-2xl border p-3" value={zTolerance} onChange={(e) => setZTolerance(e.target.value)} /></label>
              <label><span className="mb-1 block text-sm">big-M</span><input className="w-full rounded-2xl border p-3" value={bigM} onChange={(e) => setBigM(e.target.value)} /></label>
              <label><span className="mb-1 block text-sm">lambda 向量（逗号分隔）</span><input className="w-full rounded-2xl border p-3" value={lambdaVector} onChange={(e) => setLambdaVector(e.target.value)} /></label>
              <label><span className="mb-1 block text-sm">并列判断阈值</span><input type="number" step="0.001" className="w-full rounded-2xl border p-3" value={tieThreshold} onChange={(e) => setTieThreshold(e.target.value)} /></label>
              <div className="grid grid-cols-2 gap-3">
                <button onClick={handleSolve} className="rounded-2xl bg-indigo-600 px-4 py-3 text-white">{loading ? '计算中...' : '开始计算'}</button>
                <button onClick={exportJson} className="rounded-2xl border px-4 py-3">复制 JSON</button>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="模块6：结果展示" className="lg:col-span-2">
            <div className="space-y-6">
              <div className="grid gap-6 md:grid-cols-2">
                <div className="rounded-2xl border p-4">
                  <div className="font-medium">方案综合权重柱状图</div>
                  <div className="mt-4 h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={displayed.ranking || []}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" />
                        <YAxis />
                        <Tooltip />
                        <Bar dataKey="weight" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="rounded-2xl border p-4">
                  <div className="font-medium">属性全局权重饼图</div>
                  <div className="mt-4 h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={displayed.globalAttributeWeights || []} dataKey="weight" nameKey="name" outerRadius={90} label>
                          {(displayed.globalAttributeWeights || []).map((entry, index) => <Cell key={entry.id || index} fill={pieColors[index % pieColors.length]} />)}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div>
                <div className="font-medium">方案综合权重排名表</div>
                <div className="mt-3 overflow-hidden rounded-2xl border">
                  <table className="min-w-full text-sm">
                    <thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-2 text-left">排名</th><th className="px-3 py-2 text-left">方案</th><th className="px-3 py-2 text-left">综合权重</th></tr></thead>
                    <tbody>
                      {(displayed.ranking || []).map((row, idx) => (
                        <tr key={row.id || idx} className="border-t"><td className="px-3 py-2">{idx + 1}</td><td className="px-3 py-2">{row.name}</td><td className="px-3 py-2">{Number(row.weight).toFixed(4)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-2xl bg-amber-50 p-4 text-sm">
                <div className="font-medium">近似并列提示</div>
                <div className="mt-2">
                  {(displayed.nearlyTied || []).length === 0 ? '当前未识别到小于阈值的相邻方案对。' : (
                    <ul className="space-y-2">
                      {(displayed.nearlyTied || []).map((item, i) => (
                        <li key={i}>“{item.left}”与“{item.right}”的综合权重差为 {Number(item.diff).toFixed(4)}，小于阈值 {tieThreshold}。</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div>
                <div className="font-medium">局部贡献明细（专家-属性层）</div>
                <div className="mt-3 max-h-80 overflow-auto rounded-2xl border">
                  <table className="min-w-full text-sm">
                    <thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-2 text-left">专家</th><th className="px-3 py-2 text-left">属性</th><th className="px-3 py-2 text-left">贡献值</th></tr></thead>
                    <tbody>
                      {(displayed.localContribution || []).map((row, idx) => (
                        <tr key={idx} className="border-t"><td className="px-3 py-2">{row.expertName}</td><td className="px-3 py-2">{row.attributeName}</td><td className="px-3 py-2">{Number(row.value).toFixed(4)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}