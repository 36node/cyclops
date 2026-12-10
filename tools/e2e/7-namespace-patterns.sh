#!/bin/bash
# ADR-0011 已被 ADR-0014 取代，禁止继续执行旧的命名空间删除验收。
echo "模式验收已退役；请按 docs/runbooks/deploy-simplification.md 验收账号凭证与应用清理。" >&2
exit 1
