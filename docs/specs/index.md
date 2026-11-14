# 产品规格

Cyclops 产品规格分为两类：

- [当前规格](./current/)：描述系统当前行为与验收标准
- 功能规格：每个功能一个目录 `YYYYMM-NN-slug/`，正文是 `spec.md`，定稿截图放同目录的 `screens/`。保留功能设计时的意图，供追溯使用

如与功能规格冲突，以当前规格为准。

## 功能规格

目录名格式为 `YYYYMM-NN-slug`：`YYYYMM` 为设计月份，`NN` 为当月序号（从 01 起）。正文按该设计时点直写；与现行行为冲突时以 `current/` 为准。

引用规则：只允许引用更早的规格（年月更小，或同年月但序号更小）。

| 编号 | 标题 |
| --- | --- |
| [202608-01](./202608-01-playbook-with-template-and-custom-config/spec.md) | 共享模版 + 自定义配置合成 ansible playbook 部署/卸载 |
