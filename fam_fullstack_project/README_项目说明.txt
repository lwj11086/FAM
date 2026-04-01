fam_fullstack_project/
├─ frontend/                     前端 React 项目
│  ├─ public/
│  │  ├─ fam-logo.png            FAM logo 图片
│  │  ├─ fam-framework.jpg       FAM 模型框架图
│  │  └─ solve-settings-reference.png 你给的求解参数参考图
│  ├─ src/
│  │  ├─ App.jsx                 前端主页面，主要 UI 和交互都在这里
│  │  ├─ main.jsx                React 入口文件
│  │  ├─ index.css               全局样式
│  │  ├─ services/
│  │  │  └─ api.js               前端调用后端接口的位置
│  │  └─ utils/
│  │     ├─ importers.js         JSON / Excel 导入解析器
│  │     └─ sampleData.js        示例数据和初始化数据结构
│  ├─ package.json               前端依赖配置
│  ├─ vite.config.js             Vite 配置
│  ├─ tailwind.config.js         Tailwind 配置
│  ├─ postcss.config.js          PostCSS 配置
│  └─ index.html                 前端 HTML 入口
│
├─ backend/                      后端 FastAPI 项目
│  ├─ main.py                    后端接口入口
│  ├─ models.py                  请求数据结构定义
│  ├─ solver.py                  核心计算器逻辑（后端求解最主要修改位置）
│  ├─ requirements.txt           后端依赖
│  └─ README.md                  后端说明
│
└─ README_项目说明.txt            这个项目目录说明

如果你要修改“后端计算器”，最核心改：
1. backend/solver.py
如果要新增或修改前后端传输字段：
2. backend/models.py
如果只改接口地址或接口路径：
3. backend/main.py
如果只改前端展示页面：
4. frontend/src/App.jsx
如果只改 Excel / JSON 导入逻辑：
5. frontend/src/utils/importers.js

本次更新：
- backend/solver.py 已改成“更接近论文 FAM 模型”的两阶段稀疏 LP 版本
- 最重要的规则已经落实：
  专家没输入的属性（participate=False）不会生成该属性上的排序约束、方案约束、比值约束，
  并且该专家在该属性下所有 w_ijk 被强制为 0
- 如果你后面要继续把它改成更严格的论文完整版（带 x_kr 的 MILP 排序位置变量），还是继续改 backend/solver.py
