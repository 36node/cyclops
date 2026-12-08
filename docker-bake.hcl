variable "ADMIN_TAGS" {
  default = ""
}

variable "AGENT_TAGS" {
  default = ""
}

variable "GATEWAY_TAGS" {
  default = ""
}

# 默认构建所有目标
group "default" {
  targets = ["admin", "agent", "gateway"]
}

target "admin" {
  context    = "."
  dockerfile = "apps/admin/Dockerfile"
  tags       = ADMIN_TAGS != "" ? split("\n", trimspace(ADMIN_TAGS)) : []
}

target "agent" {
  context    = "."
  dockerfile = "apps/agent/Dockerfile"
  tags       = AGENT_TAGS != "" ? split("\n", trimspace(AGENT_TAGS)) : []
}

target "gateway" {
  context    = "."
  dockerfile = "apps/gateway/Dockerfile"
  tags       = GATEWAY_TAGS != "" ? split("\n", trimspace(GATEWAY_TAGS)) : []
}

