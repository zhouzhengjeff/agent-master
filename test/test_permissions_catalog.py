"""
权限目录常量与通配匹配测试
"""
import pytest
from src.core.permissions import (
    MODULES,
    PERMISSION_CATALOG,
    permission_satisfies,
    expand_permissions,
    OLD_PERM_CODES,
)


def test_catalog_has_60_entries():
    """权限目录应该有 60 条记录"""
    # 51 显式 + 9 通配
    assert len(PERMISSION_CATALOG) == 60


def test_all_wildcards_present():
    """每个模块都应该有一个通配权限"""
    for m in MODULES:
        assert f"{m}:*" in PERMISSION_CATALOG


def test_reserved_codes_present():
    """预留编码应该在目录中"""
    for c in ("user:reset", "model:set_default", "agent:test", "prompt:test"):
        assert c in PERMISSION_CATALOG


def test_wildcard_satisfies_any_action_in_module():
    """持有通配权限应该满足该模块下所有操作"""
    assert permission_satisfies({"agent:*"}, "agent:create") is True
    assert permission_satisfies({"agent:*"}, "agent:rollback") is True
    assert permission_satisfies({"agent:*"}, "agent:read") is True
    assert permission_satisfies({"model:*"}, "model:create") is True


def test_explicit_read_does_not_satisfy_write():
    """只读权限不应该满足写操作"""
    assert permission_satisfies({"agent:read"}, "agent:create") is False
    assert permission_satisfies({"agent:read"}, "agent:rollback") is False
    assert permission_satisfies({"agent:read"}, "agent:read") is True


def test_other_module_not_satisfied():
    """不同模块的权限不应该相互影响"""
    assert permission_satisfies({"agent:*"}, "user:create") is False
    assert permission_satisfies({"user:create"}, "agent:create") is False


def test_empty_permissions_denies():
    """空权限集合应该都不满足"""
    assert permission_satisfies(set(), "agent:read") is False
    assert permission_satisfies(set(), "user:create") is False


def test_expand_permissions_expands_wildcards():
    """expand_permissions 应该把通配权限展开为所有显式权限"""
    expanded = expand_permissions({"agent:*"})
    assert "agent:create" in expanded
    assert "agent:read" in expanded
    assert "agent:update" in expanded
    assert "agent:delete" in expanded
    assert "agent:publish" in expanded
    assert "agent:rollback" in expanded
    assert "agent:test" in expanded
    assert len(expanded) == 7


def test_expand_permissions_keeps_explicit():
    """expand_permissions 应该保留显式权限"""
    expanded = expand_permissions({"agent:read", "user:create"})
    assert "agent:read" in expanded
    assert "user:create" in expanded


def test_expand_permissions_empty():
    """空权限集合应该返回空列表"""
    assert expand_permissions(set()) == []


def test_expand_permissions_sorted():
    """展开后的权限应该是排序后的"""
    expanded = expand_permissions({"user:*", "agent:*"})
    assert expanded == sorted(expanded)