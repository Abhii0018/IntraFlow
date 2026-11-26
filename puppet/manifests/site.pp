# IntraFlow Infrastructure Configuration Manifest
# Domain: Declarative System & Package Configuration

node default {

  # 1. Base Package Management
  $required_packages = ['curl', 'git']

  package { $required_packages:
    ensure => installed,
  }

  # 2. Host Directory & Permission Structure
  file { '/opt/intraflow':
    ensure  => directory,
    owner   => 'root',
    group   => 'staff',
    mode    => '0755',
  }

  file { '/opt/intraflow/backend':
    ensure  => directory,
    owner   => 'root',
    group   => 'staff',
    mode    => '0755',
    require => File['/opt/intraflow'],
  }

  file { '/opt/intraflow/website':
    ensure  => directory,
    owner   => 'root',
    group   => 'staff',
    mode    => '0755',
    require => File['/opt/intraflow'],
  }

  # 3. Environment & Runtime Configuration
  file { '/opt/intraflow/.env':
    ensure  => file,
    owner   => 'root',
    mode    => '0644',
    content => "# IntraFlow Runtime Configuration\nPORT=3000\nNGINX_PORT=8080\nNODE_ENV=production\n",
    require => File['/opt/intraflow'],
  }

  # 4. Service State Declaration
  service { 'docker':
    ensure  => running,
    enable  => true,
  }

  # 5. Application Dependency & Deployment Execution
  exec { 'install_backend_dependencies':
    command     => '/usr/bin/npm install --production',
    cwd         => '/opt/intraflow/backend',
    refreshonly => true,
    subscribe   => File['/opt/intraflow/backend'],
  }

  exec { 'run_terraform_provisioning':
    command     => '/usr/local/bin/terraform apply -auto-approve',
    cwd         => '/opt/intraflow',
    refreshonly => true,
    require     => Service['docker'],
  }

  notify { 'intraflow_status':
    message => 'IntraFlow system state successfully verified and declared via Puppet.',
  }
}
