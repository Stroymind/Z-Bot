# Skill: `code-project-check` (v0.1.0)

## 执行步骤
1. 调用 `read_workspace` 扫描授权工作区根目录，识别项目语言、包管理器与锁文件（`package.json` / `pnpm-lock.yaml` / `package-lock.json` / `pyproject.toml` / `requirements.txt`）。
2. 调用 `code_check` 在只读/白名单模式下执行项目诊断或测试命令，真实捕获 `exit_code`、标准输出与错误摘要。
3. 调用 `create_report` 生成带 SHA-256 校验和与诊断明细的 Markdown 报告产物。
4. 交由独立验收器 `build-test-verify` 只读复核：若 `exit_code != 0`，严禁将任务标记为 `completed`（必须如实标记为 `failed` 或 `partial`）。
