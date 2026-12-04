# UC-12 版本发布与回滚

## 概述
版本发布与回滚扩展 Agent 管理功能，允许用户发布新版本 Agent 并回滚到历史版本。

## 参与者
- 主要参与者：运营人员

## 前置条件
1. 用户已登录系统并拥有有效的 JWT token
2. 用户拥有 `agent:publish` 和 `agent:rollback` 权限

## 主要流程
1. 用户访问 Agent 版本列表端点
2. 系统解析 token 并检查 `agent:publish` 和 `agent:rollback` 权限
3. 如果有权限，系统返回版本列表
4. 用户可发布新版本 Agent
5. 用户可回滚到历史版本

## 异常流程
- 若用户无权限，系统返回 403 禁止访问
- 若发布或回滚失败，系统返回错误状态

## 关键接口
- `GET /agents/{id}/versions` - 获取版本列表
- `POST /agents/{id}/publish` - 发布版本
- `POST /agents/{id}/rollback` - 回滚版本

## 活动图
详见 `uc12_version.puml` 文件。

## 备注
版本发布与回滚是 Agent 管理的扩展功能，允许用户管理 Agent 的版本历史。