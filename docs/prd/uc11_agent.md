# UC-11 Agent 管理

## 概述
Agent 管理模块负责 Agent 的创建、编辑、删除、启动/停止功能。

## 参与者
- 主要参与者：运营人员

## 前置条件
1. 用户已登录系统并拥有有效的 JWT token
2. 用户拥有 `agent:*` 权限

## 主要流程
1. 用户访问 Agent 列表或详情端点
2. 系统解析 token 并检查 `agent:*` 权限
3. 如果有权限，系统返回 Agent 列表或详情
4. 用户可新建 Agent，包括名称、描述、配置
5. 用户可编辑 Agent 详情
6. 用户可删除 Agent
7. 用户可启动 Agent
8. 用户可停止 Agent

## 异常流程
- 若用户无权限，系统返回 403 禁止访问
- 若 Agent 启动失败，系统返回错误状态

## 关键接口
- `GET /agents` - 获取 Agent 列表
- `GET /agents/{id}` - 获取 Agent 详情
- `POST /agents` - 新建 Agent
- `PUT /agents/{id}` - 编辑 Agent
- `DELETE /agents/{id}` - 删除 Agent
- `POST /agents/{id}/start` - 启动 Agent
- `POST /agents/{id}/stop` - 停止 Agent

## 活动图
详见 `uc11_agent.puml` 文件。

## 备注
Agent 管理是运营人员的核心业务模块，包含 Agent 的创建、编辑、删除和状态管理功能。