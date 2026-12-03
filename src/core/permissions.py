"""
权限目录常量与通配匹配函数
由 PRD §7.2 权限点目录及 §19-11 预留编码定义
"""
from typing import Iterable

# 9 个模块名（PRD §7.1）
MODULES: tuple[str, ...] = (
    "user",
    "role",
    "permission",
    "provider",
    "model",
    "prompt",
    "knowledge",
    "tool",
    "agent",
)

# 60 条权限：51 个显式 + 9 个模块通配
PERMISSION_CATALOG: dict[str, tuple[str, str]] = {
    # user 模块 (6 个显式 + 1 个通配)
    "user:read": ("用户阅读", "查看用户列表与详情"),
    "user:create": ("用户创建", "创建新用户"),
    "user:update": ("用户更新", "更新用户信息"),
    "user:delete": ("用户删除", "删除用户"),
    "user:reset": ("密码重置", "重置用户密码"),
    "user:assign_role": ("分配角色", "为用户分配角色"),
    "user:*": ("用户管理", "用户模块全部权限"),

    # role 模块 (6 个显式 + 1 个通配)
    "role:read": ("角色阅读", "查看角色列表与详情"),
    "role:create": ("角色创建", "创建新角色"),
    "role:update": ("角色更新", "更新角色信息"),
    "role:delete": ("角色删除", "删除角色"),
    "role:assign_permission": ("分配权限", "为角色分配权限"),
    "role:*": ("角色管理", "角色模块全部权限"),

    # permission 模块 (5 个显式 + 1 个通配)
    "permission:read": ("权限阅读", "查看权限列表与详情"),
    "permission:create": ("权限创建", "创建新权限"),
    "permission:update": ("权限更新", "更新权限信息"),
    "permission:delete": ("权限删除", "删除权限"),
    "permission:*": ("权限管理", "权限模块全部权限"),

    # provider 模块 (5 个显式 + 1 个通配)
    "provider:read": ("供应商阅读", "查看供应商列表与详情"),
    "provider:create": ("供应商创建", "创建新供应商"),
    "provider:update": ("供应商更新", "更新供应商信息"),
    "provider:delete": ("供应商删除", "删除供应商"),
    "provider:test": ("供应商测试", "测试供应商连接"),
    "provider:*": ("供应商管理", "供应商模块全部权限"),

    # model 模块 (5 个显式 + 1 个通配)
    "model:read": ("模型阅读", "查看模型列表与详情"),
    "model:create": ("模型创建", "创建新模型"),
    "model:update": ("模型更新", "更新模型信息"),
    "model:delete": ("模型删除", "删除模型"),
    "model:set_default": ("设为默认模型", "设为默认模型"),  # 预留编码
    "model:*": ("模型管理", "模型模块全部权限"),

    # prompt 模块 (7 个显式 + 1 个通配)
    "prompt:read": ("Prompt阅读", "查看Prompt列表与详情"),
    "prompt:create": ("Prompt创建", "创建新Prompt"),
    "prompt:update": ("Prompt更新", "更新Prompt信息"),
    "prompt:delete": ("Prompt删除", "删除Prompt"),
    "prompt:publish": ("Prompt发布", "发布Prompt版本"),
    "prompt:rollback": ("Prompt回滚", "回滚Prompt到旧版本"),
    "prompt:test": ("Prompt测试", "测试Prompt效果"),  # 预留编码
    "prompt:*": ("Prompt管理", "Prompt模块全部权限"),

    # knowledge 模块 (7 个显式 + 1 个通配)
    "knowledge:read": ("知识库阅读", "查看知识库列表与详情"),
    "knowledge:create": ("知识库创建", "创建新知识库"),
    "knowledge:update": ("知识库更新", "更新知识库信息"),
    "knowledge:delete": ("知识库删除", "删除知识库"),
    "knowledge:upload": ("文档上传", "上传知识库文档"),
    "knowledge:reindex": ("重新索引", "重新索引或重试处理"),
    "knowledge:retrieval_test": ("检索测试", "测试检索效果"),
    "knowledge:*": ("知识库管理", "知识库模块全部权限"),

    # tool 模块 (5 个显式 + 1 个通配)
    "tool:read": ("工具阅读", "查看工具列表与详情"),
    "tool:create": ("工具创建", "创建新工具"),
    "tool:update": ("工具更新", "更新工具信息"),
    "tool:delete": ("工具删除", "删除工具"),
    "tool:test": ("工具测试", "测试工具功能"),
    "tool:*": ("工具管理", "工具模块全部权限"),

    # agent 模块 (7 个显式 + 1 个通配)
    "agent:read": ("Agent阅读", "查看Agent列表与详情"),
    "agent:create": ("Agent创建", "创建新Agent"),
    "agent:update": ("Agent更新", "更新Agent信息"),
    "agent:delete": ("Agent删除", "删除Agent"),
    "agent:publish": ("Agent发布", "发布Agent版本"),
    "agent:rollback": ("Agent回滚", "回滚Agent到旧版本"),
    "agent:test": ("Agent测试", "测试Agent效果"),  # 预留编码
    "agent:*": ("Agent管理", "Agent模块全部权限"),
}

# 旧权限编码（计划书 §8.5 中需删除的 12 个）
OLD_PERM_CODES: frozenset[str] = frozenset({
    "user:list",
    "role:list",
    "role:assign",
    "agent:*",  # 旧版通配，会被新的细化编码取代
    "model:*",
    "prompt:*",
    "knowledge:*",
    "tool:*",
})


def permission_satisfies(held: set[str], required: str) -> bool:
    """
    检查持有的权限集合是否满足所需权限。

    - 显式编码命中：持有 "agent:read" 支持 "agent:read"
    - 通配命中：持有 "agent:*" 支持任意 "agent:x"
    - 仅通配不命中显式：持有 "agent:*" 不支持 "user:create"
    - 只读不满足写：持有 "agent:read" 不支持 "agent:create"

    Args:
        held: 用户持有的权限编码集合
        required: 所需的权限编码

    Returns:
        bool: 是否满足权限要求
    """
    if not held or not required:
        return False

    # 显式命中
    if required in held:
        return True

    # 检查通配匹配
    # 所需权限的模块前缀
    if ":" in required:
        module = required.split(":")[0]
        wildcard = f"{module}:*"
        if wildcard in held:
            return True

    return False


def expand_permissions(held: set[str]) -> list[str]:
    """
    将权限集合中的通配权限展开为所有显式权限点。

    持有 "agent:*" → ["agent:create", "agent:delete", "agent:publish", "agent:read", "agent:rollback", "agent:test", "agent:update"]

    Args:
        held: 用户持有的权限编码集合（可能包含通配）

    Returns:
        list[str]: 展开后的显式权限列表（排序后去重）
    """
    if not held:
        return []

    expanded: set[str] = set()

    for perm in held:
        if perm.endswith(":*"):
            # 展开通配权限
            module = perm[:-2]  # 去掉 ":*"
            for code in PERMISSION_CATALOG:
                if code.startswith(f"{module}:") and code != perm:
                    expanded.add(code)
        else:
            expanded.add(perm)

    return sorted(expanded)