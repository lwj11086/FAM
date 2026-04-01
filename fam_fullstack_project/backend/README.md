# FAM Backend

核心后端入口：`main.py`

真正需要改“后端计算器”的时候，优先改：

- `solver.py`：核心求解逻辑
- `models.py`：前后端数据结构
- `main.py`：接口层，通常改得少