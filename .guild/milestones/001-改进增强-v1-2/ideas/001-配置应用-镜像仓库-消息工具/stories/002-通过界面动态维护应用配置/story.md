---
no: 2
type: "STORY"
title: "通过界面动态维护应用配置"
assigneeId: "vO8U-ND0rKAuZFfTd5ySJ"
ownerId: "LKfhIpbHvTEm8oczF5SSq"
status: "CLOSED"
level: 2
milestone: "改进增强 v1.2"
milestoneNo: 1
parentNo: 1
createdAt: "2026-06-25T02:24:02.259Z"
updatedAt: "2026-07-19T03:28:58.424Z"
---

# 通过界面动态维护应用配置

作为运维人员，我希望在系统部署后通过管理界面维护应用配置，而不需要修改配置文件并重新部署服务，从而提升配置变更效率并降低运维成本。

### 页面范围

* `/settings/applications`：维护应用配置
* 左侧导航栏新增一个设置菜单（跟工具同级别）菜单名：设置/应用设置；icon：settings<img height="96" width="100" src="https://s3.adventurer.tech/adventurer-next/temp/co3wLaFGclow_FUtf1eX6" />

### 验收标准

* 用户登录后可以访问设置页面。
* 用户可以查看当前数据库中的配置内容。
* 运维人员可以新增、编辑、删除应用配置。
* 保存配置时，系统必须进行服务端校验，校验规则应与当前配置文件的 Zod schema 尽量保持一致（inventory配置字段移动到application.playbook内）。
* 配置保存成功后，相关功能页面应读取最新数据库配置，不需要重新部署服务。
* 配置保存失败时，页面应显示明确的错误原因。
* 系统应避免把敏感信息放入这些可编辑配置中；密钥、密码、token 等仍应通过环境变量或密钥管理系统维护。
* 数据库记录通用配置变更审计日志，包括修改人、修改时间、操作类型（创建/更新/删除）、资源（id或name）。

### 应用配置页

* 列表展示每个应用的名称name、命名空间namespace、目标集群inventory、站点剧本目录site和操作。
* 名称可点击打开详情dialog，dialog主标题展示应用名称，副标题展示namespace，dialog底部展示 关闭 和 编辑 按钮，点击编辑进入编辑模式，用代码字体展示和编辑，暂时不做更美化的编辑界面。
* 编辑模式dialog底部展示 关闭 和 保存 按钮，点击 保存 进入 详情模式。
* 操作列点击后可以选择编辑或删除。
