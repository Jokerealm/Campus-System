# Campus-System

Campus 为学校、教师、家长和学生提供统一工作台。学校按学期查看考试，教师准备教学材料并诊断班级学情，学生整理错题和练习，家长查看关联孩子的学习记录。

## 目录

- [页面展示](#页面展示)
- [本次更新](#本次更新)
- [快速开始](#快速开始)
- [演示素材](#演示素材)
- [页面使用](#页面使用)
- [部署说明](#部署说明)
- [主要特征](#主要特征)
- [技术点](#技术点)
- [完成情况](#完成情况)
- [项目结构](#项目结构)

## 页面展示

| 校园工作台 | 题目核对 |
|---|---|
| ![校园工作台](docs/screenshots/campus-home.webp) | ![题目核对](docs/screenshots/question-review.png) |

| 优先讲评 | 知识点诊断 |
|---|---|
| ![优先讲评](docs/screenshots/priority-analysis.png) | ![知识点诊断](docs/screenshots/knowledge-diagnosis.png) |

| 推荐题目 | 报告导出 |
|---|---|
| ![推荐题目](docs/screenshots/recommendations.png) | ![报告导出](docs/screenshots/report-export.png) |

## 本次更新

- 教师端首页与导航优化：工作区布局更紧凑，导航固定展示当前流程与矫正状态。
- 知识点智能矫正升级：默认处理全卷题目，支持批量模型请求，并同步刷新诊断与推荐题。
- 题目核对与推荐题流程完善：题干、选项、题图确认更清晰，推荐题可编辑。
- 代码结构整理：顶层 P2 包统一为 `campus_p2/`，移除无主流程引用的 `qpaper/`。

## 快速开始

以下命令以 Windows PowerShell 为准。

```powershell
git clone git@github.com:Jokerealm/Campus-System.git
cd Campus-System
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start_local_demo.ps1
```

启动后打开：

```text
校园工作台: http://127.0.0.1:5176/?apiBase=http%3A%2F%2F127.0.0.1%3A8000
P2 API: http://127.0.0.1:8000
P3 API: http://127.0.0.1:8103
```

停止本地服务：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\stop_local_demo.ps1
```

如果使用 **cmd / 批处理** 终端，可以直接调用 `.bat` 脚本：

```bat
.\scripts\start_local_demo.bat
.\scripts\stop_local_demo.bat
```

> 两个版本（`.ps1` / `.bat`）功能等价：自动准备 Python 虚拟环境、安装前端依赖、初始化 SQLite 数据库、启动 P2 / P3 服务与 Vite 前端。

## 初高中课程与组卷

在「教师空间」进入「题库组卷」，选择学段、学科、题型和考查内容。点击「选入」逐题组卷，也可以指定题量后自动选题，再调整顺序和分值。点击「保存试卷」后即可在「组卷历史」重新打开。导出 Word 时可以选择学生卷或附参考答案和解析的教师卷。导出会先保存，历史按学校和教师账号隔离。

系统提供初一、初二、初三、高一、高二、高三六个年级，可选科目为语文、数学、英语、历史、政治、物理、化学、生物、地理。学生在「AI 陪跑」选择课程后，可以做诊断、练习指定考点和复测。课程综合练习按学段课标组织，初中数学另有人教版、北师大版分年级练习。选择题自动核对，写作、材料分析和实践活动可提交作答后对照参考要点。作答记录和家长报告分别统计已作答题量和可判分题的正确率。

题库在本地提供原创练习及解析。每门课的「命题依据」可查课程标准、公开试题或地方考试说明。英语听力题可在网页播放，教师答案卷另附朗读稿。地方考试的科目组合、题型和计分以对应地区、年度的考试说明为准。课程依据可查阅[教育部义务教育课程标准](https://www.moe.gov.cn/srcsite/A26/s8001/202204/t20220420_619921.html)、[福建省教育厅课标日常修订说明](https://jyt.fj.gov.cn/xxgk/gggs/202603/t20260313_7109906.htm)及[教育部教育考试院外语适应性试卷](https://www.neea.edu.cn/html1/report/2401/499-1.htm)。

## AI 答疑与理科实验室

校园导航提供「AI 答疑」和「理科实验室」两个独立入口。在答疑页 `/tutor/` 输入题目或上传题图，可以查看分步解答并继续追问。在实验目录 `/science/` 可按学科、学段、章节关键词查找 32 个物理实验和 10 个化学实验。实验链接可直接发给学生，例如 `/science/#senior-projectile`。实验内的「问助教」会带着当前实验进入答疑页。两个板块与工作区共用主题。

原有启动脚本同时提供实验台。只使用实验和本地文字解题时，可以单独启动前端。

```powershell
cd frontend
pnpm install
pnpm dev
```

打开 `http://127.0.0.1:5173/tutor/` 进入 AI 答疑。需要图片解题或在线模型时，在仓库根目录的本地 `.env` 或启动终端设置 `DEEPSEEK_API_KEY`，可通过 `DEEPSEEK_BASE_URL` 和 `TUTOR_MODEL` 指定兼容服务与模型。密钥仅在服务端读取。默认使用 `deepseek-flash`，解题与动画编排均启用 `high` 推理强度。双轨弹簧三问的解答下方会生成可播放的演示，并提供原题交互实验台。

`pnpm build` 同时生成主站、答疑与实验页面。开发与 `pnpm preview` 预览都提供同源 `/api/tutor/health` 和 `/api/tutor/solve` 接口。纯静态部署支持实验及本地解题；部署在线助教时需由 Node 服务挂载 `frontend/server/tutor.mjs` 导出的中间件，并将上述接口转发至该服务。

## 演示素材

- Word 试卷样例：`examples/demo_inputs/2025年上海市中考数学试卷.docx`
- 成绩表样例：`examples/demo_inputs/sample_exam_scores.xlsx`
- 50 套示范成绩表：`examples/demo_score_sheets_50/`
- 50 套示范成绩表压缩包：`examples/demo_score_sheets_50.zip`

在首页进入「教师空间 → 考试导入」，选择样例试卷和成绩表，填写考试日期后点击「开始分析」。

## 页面使用

| 空间 | 使用方式 |
|---|---|
| 学校 | 切换学期查看考试明细、班级覆盖和各场平均得分率。第一学期为 9 月至次年 1 月，第二学期为 2 月至 8 月。缺少日期的历史记录单独列出。 |
| 教师 | 在教学工具中备课、生成变式和试卷、批阅作答。导入试卷和成绩表后，还可引用本场题目或班级薄弱点生成教学调整方案。 |
| 家长 | 查看关联孩子的去重完成题数、累计作答次数、正确率、错题和知识点掌握情况。可在账号目录中通过家长记录的 `student_ids` 配置关联，示例见 `examples/identity_directory.demo.json`。 |
| 学生 | 在错题本中每张照片上传一道题，对照原图修订题干、知识点和错因后确认归档。可在学习诊断中按薄弱点练习，或进入 AI 答疑和理科实验室继续学习。 |

### 教师考试分析

1. 上传 Word 试卷和成绩表。
2. 系统解析题目、题型、选项、表格、题图和成绩统计。
3. 在“核对题目”中逐题确认题干、题型、满分和知识点，也可以一键确认全部。
4. 查看“优先讲评”和“知识点诊断”，定位班级薄弱点。
5. 查看并编辑“推荐题目”，推荐会随知识点和失分率刷新。
6. 点击“导出 Word”，生成可继续修改的讲评报告。

## 部署说明

本地演示部署由 `scripts/start_local_demo.ps1` 托管，会自动准备 Python 虚拟环境、前端依赖、SQLite 数据库、P2 服务、P3 服务和 Vite 前端。

如需手动启动：

```powershell
cd backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

另开终端：

```powershell
cd frontend
pnpm install
pnpm dev --host 127.0.0.1 --port 5176
```

错题识别在 Windows 上使用系统 OCR。在 Linux 上安装 Tesseract 及中文简体语言包后可识别中文。识别失败时，学生可对照原图补录。

如需启用大模型能力，请在本地 `.env` 中配置 `CAMPUS_LLM_BASE_URL`、`CAMPUS_LLM_API_KEY` 和 `CAMPUS_LLM_MODEL`。`CAMPUS_LLM_TAG_BATCH_SIZE` 控制每批矫正题量。仓库只提交 `.env.example`，不要提交真实密钥。

## 主要特征

- 统一校园入口：四个角色空间共用导航、外观设置和移动端菜单。
- Word 切题：支持从 `.docx` 中提取题干、选项、表格、图片和基础数学排版。
- 教师确认：支持逐题编辑题干、题型、满分、题图和知识点。
- 学情诊断：按得分率、失分率和知识点聚合班级薄弱项。
- 推荐练习：按薄弱知识点检索题库，推荐题随知识点和错误率更新。
- 讲评报告：生成 Word 讲评材料，包含考试概况、优先讲评题、知识点诊断和推荐练习。
- 管理能力：保留服务状态、审计日志、AI 生成题审核等管理员入口，但默认不暴露给教师演示首页。

## 技术点

- 后端：FastAPI + Pydantic 契约 + SQLite 本地持久化。
- 前端：React + Vite，教师端工作台式布局。
- P1：Word 试卷结构化解析，输出标准化题目结构。
- P2：考试管理、成绩分析、教师确认、知识点诊断、报告导出。
- P3：题库、知识点、推荐题和训练包接口。
- 大模型：可选 OpenAI-compatible API，用于全卷知识点智能矫正和题目生成；未配置时使用规则兜底。
- 交付脚本：PowerShell 一键启动/停止，本地 smoke 与 preflight 脚本用于演示前自检。

## 完成情况

| 模块 | 状态 | 说明 |
|---|---|---|
| 教师端主流程 | 已实现 | Word + 成绩表上传、题目核对、诊断、推荐、导出可跑通 |
| Word 切题 | 已实现第一版 | 适合格式较规范的 Word 试卷，公式/表格/图片已做基础保真 |
| 成绩表解析 | 已实现 | 支持示范 Excel/CSV 格式 |
| 知识点诊断 | 已实现 | 规则标注 + 可选大模型矫正 |
| 推荐题目 | 已实现 | 与知识点和失分率绑定，可编辑 |
| Word 讲评报告 | 已实现第一版 | 可下载并继续人工修改 |
| 题库服务 | 已实现第一版 | 50 套示范成绩表和题库 fixture 可用于演示 |
| PDF/图片切题 | 未作为默认流程 | 仍需 OCR/VLM 工程化优化，当前演示默认使用 Word 切题 |
| 正式账号/RBAC | 未实现生产版 | 当前为本地演示身份和基础权限边界 |
| 生产部署 | 未完成 | 当前以 Windows 本地演示和内网试运行为主 |

## 项目结构

```text
backend/                 P2 FastAPI 服务
frontend/                四类角色工作台、理科实验和管理后台
campus_p1/               P1 输入处理与 Word 切题相关代码
campus_p2/               P2 契约、分析、报告导出、P3 适配
campus_p3/               题库、知识点和学生练习服务
examples/                演示输入、成绩表和账号目录样例
docs/screenshots/        README 页面截图
scripts/                 启停、smoke、preflight 和导入脚本
```
