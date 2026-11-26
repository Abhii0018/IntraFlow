variable "container_name" {
  description = "Name of the Docker container for the Nginx web server"
  type        = string
  default     = "smart-infrastructure-server"
}

variable "nginx_external_port" {
  description = "Host port mapped to Nginx container port 80"
  type        = number
  default     = 8080
}
