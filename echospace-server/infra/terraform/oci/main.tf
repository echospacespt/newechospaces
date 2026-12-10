terraform {
  required_providers {
    oci = {
      source  = "oracle/oci"
      version = "~> 6.0"
    }
  }
}

variable "compartment_ocid" {
  type = string
}

variable "region" {
  type    = string
  default = "eu-frankfurt-1"
}

variable "availability_domain" {
  type = string
}

variable "ubuntu_image_ocid" {
  type = string
}

variable "ssh_public_key_path" {
  type    = string
  default = "~/.ssh/id_ed25519.pub"
}

variable "repo_url" {
  type = string
}

variable "domain" {
  type = string
}

provider "oci" {
  region = var.region
}

resource "oci_core_vcn" "echospace_vcn" {
  compartment_id = var.compartment_ocid
  cidr_blocks    = ["10.10.0.0/16"]
  display_name   = "echospace-vcn"
  dns_label      = "echospace"
}

resource "oci_core_internet_gateway" "echospace_igw" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.echospace_vcn.id
  enabled        = true
  display_name   = "echospace-igw"
}

resource "oci_core_route_table" "echospace_rt" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.echospace_vcn.id
  display_name   = "echospace-rt"

  route_rules {
    destination       = "0.0.0.0/0"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_internet_gateway.echospace_igw.id
  }
}

resource "oci_core_network_security_group" "echospace_nsg" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.echospace_vcn.id
  display_name   = "echospace-nsg"
}

resource "oci_core_network_security_group_security_rule" "allow_ssh" {
  network_security_group_id = oci_core_network_security_group.echospace_nsg.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = "0.0.0.0/0"
  source_type               = "CIDR_BLOCK"
  tcp_options {
    destination_port_range {
      min = 22
      max = 22
    }
  }
}

resource "oci_core_network_security_group_security_rule" "allow_http" {
  network_security_group_id = oci_core_network_security_group.echospace_nsg.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = "0.0.0.0/0"
  source_type               = "CIDR_BLOCK"
  tcp_options {
    destination_port_range {
      min = 80
      max = 80
    }
  }
}

resource "oci_core_network_security_group_security_rule" "allow_https" {
  network_security_group_id = oci_core_network_security_group.echospace_nsg.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = "0.0.0.0/0"
  source_type               = "CIDR_BLOCK"
  tcp_options {
    destination_port_range {
      min = 443
      max = 443
    }
  }
}

resource "oci_core_network_security_group_security_rule" "allow_egress_all" {
  network_security_group_id = oci_core_network_security_group.echospace_nsg.id
  direction                 = "EGRESS"
  protocol                  = "all"
  destination               = "0.0.0.0/0"
  destination_type          = "CIDR_BLOCK"
}

resource "oci_core_subnet" "echospace_public_subnet" {
  compartment_id             = var.compartment_ocid
  vcn_id                     = oci_core_vcn.echospace_vcn.id
  cidr_block                 = "10.10.1.0/24"
  display_name               = "echospace-public-subnet"
  dns_label                  = "pub"
  route_table_id             = oci_core_route_table.echospace_rt.id
  prohibit_public_ip_on_vnic = false
}

resource "oci_core_instance" "echospace_server" {
  availability_domain = var.availability_domain
  compartment_id      = var.compartment_ocid
  shape               = "VM.Standard.E4.Flex"
  display_name        = "echospace-prod-01"

  shape_config {
    ocpus         = 2
    memory_in_gbs = 8
  }

  source_details {
    source_type = "image"
    source_id   = var.ubuntu_image_ocid
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.echospace_public_subnet.id
    nsg_ids          = [oci_core_network_security_group.echospace_nsg.id]
    assign_public_ip = true
  }

  metadata = {
    ssh_authorized_keys = file(var.ssh_public_key_path)
    user_data = base64encode(templatefile("${path.module}/cloud-init.yaml", {
      repo_url = var.repo_url
      domain   = var.domain
    }))
  }
}

output "public_ip" {
  value = oci_core_instance.echospace_server.public_ip
}
