output "container_id" {
  description = "Docker Container ID of the deployed Nginx web server"
  value       = docker_container.webserver.id
}

output "dashboard_url" {
  description = "Access URL for the IntraFlow Dashboard"
  value       = "http://localhost:${docker_container.webserver.ports[0].external}"
}

output "container_name" {
  description = "Name of the deployed container"
  value       = docker_container.webserver.name
}
