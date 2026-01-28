variable "ADMIN_TAGS" {
  default = ""
}

variable "WWW_TAGS" {
  default = ""
}

# 默认构建所有目标
group "default" {
  targets = ["admin", "www"]
}

target "admin" {
  context    = "."
  dockerfile = "apps/admin/Dockerfile"
  tags       = ADMIN_TAGS != "" ? split("\n", trimspace(ADMIN_TAGS)) : []
}

target "www" {
  context    = "."
  dockerfile = "apps/www/Dockerfile"
  tags       = WWW_TAGS != "" ? split("\n", trimspace(WWW_TAGS)) : []
}
