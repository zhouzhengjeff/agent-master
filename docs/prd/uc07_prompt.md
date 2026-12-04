# UC-07 Prompt 管理

## 概述
Prompt 管理模块负责 Prompt 的创建、编辑、删除、发布、回滚和测试功能。

## 参与者
- 主要参与者：运营人员

## 前置条件
1. 用户已登录系统并拥有有效的 JWT token
2. 用户拥有 `prompt:*` 权限

## 主要流程
1. 用户访问 Prompt 列表或详情端点
2. 系统解析 token 并检查 `prompt:*` 权限
3. 如果有权限，系统返回 Prompt 列表或详情
4. 用户可新建 Prompt，包括标题、内容、变量
5. 用户可编辑 Prompt 内容和变量
6. 用户可删除 Prompt
7. 用户可发布 Prompt
8. 用户可回滚 Prompt 到历史版本
9. 用户可测试 Prompt 与模型交互

## 异常流程
- 若用户无权限，系统返回 403 禁止访问
- 若用户无法发布 Prompt，系统返回 403 禁止操作

## 关键接口
- `GET /prompts` - 获取 Prompt 列表
- `GET /prompts/{id}` - 获取 Prompt 详情
- `POST /prompts` - 新建 Prompt
- `PUT /prompts/{id}` - 编辑 Prompt
- `DELETE /prompts/{id}` - 删除 Prompt
- `POST /prompts/{id}/publish` - 发布 Prompt
- `POST /prompts/{id}/rollback` - 回滚 Prompt

## 活动图
详见 `uc07_prompt.puml` 文件。

## 备注
Prompt 管理是运营人员的核心业务模块，包含 Prompt 的创建、编辑、发布和测试功能。