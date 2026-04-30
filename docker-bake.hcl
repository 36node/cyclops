variable "ADMIN_TAGS" {
  default = ""
}

variable "RUNNER_TAGS" {
  default = ""
}

variable "DB_TAGS" {
  default = ""
}

# 默认构建所有目标
group "default" {
  targets = ["admin", "runner", "db"]
}

target "admin" {
  context    = "."
  dockerfile = "apps/admin/Dockerfile"
  tags       = ADMIN_TAGS != "" ? split("\n", trimspace(ADMIN_TAGS)) : []
}

target "runner" {
  context    = "."
  dockerfile = "apps/runner/Dockerfile"
  tags       = RUNNER_TAGS != "" ? split("\n", trimspace(RUNNER_TAGS)) : []
}

target "db" {
  context    = "."
  dockerfile = "packages/db/Dockerfile"
  tags       = DB_TAGS != "" ? split("\n", trimspace(DB_TAGS)) : []
}
