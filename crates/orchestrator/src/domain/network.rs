use kube::CustomResource;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use utoipa::ToSchema;

// API Models

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct BlockConnectivityRequest {
    #[schema(example = "node-1")]
    pub source_node: String,
    #[schema(example = "node-2")]
    pub destination_node: String,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct LatencyRequest {
    #[schema(example = "node-1")]
    pub source_node: String,
    #[schema(example = "node-2")]
    pub destination_node: String,
    #[schema(example = 100)]
    pub latency_ms: u32,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct PacketLossRequest {
    #[schema(example = "node-1")]
    pub source_node: String,
    #[schema(example = "node-2")]
    pub destination_node: String,
    #[schema(example = 20)]
    pub loss_percent: u32,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct NetworkPolicyResponse {
    #[schema(example = "block-node-1-to-node-2")]
    pub policy_name: String,
    #[schema(example = "Applied")]
    pub status: String,
    #[schema(example = "Network policy created successfully")]
    pub message: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct NetworkPolicy {
    pub name: String,
    pub policy_type: String,
    pub source_node: String,
    pub destination_node: String,
    pub details: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ListPoliciesResponse {
    pub policies: Vec<NetworkPolicy>,
}

// Cilium CRD Models

/// Cilium Network Policy CRD
/// API Group: cilium.io/v2
#[derive(CustomResource, Deserialize, Serialize, Clone, Debug, JsonSchema)]
#[kube(
    group = "cilium.io",
    version = "v2",
    kind = "CiliumNetworkPolicy",
    namespaced
)]
#[serde(rename_all = "camelCase")]
pub struct CiliumNetworkPolicySpec {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub endpoint_selector: Option<EndpointSelector>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub ingress: Option<Vec<IngressRule>>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub egress: Option<Vec<EgressRule>>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub egress_deny: Option<Vec<EgressRule>>,
}

#[derive(Deserialize, Serialize, Clone, Debug, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct EndpointSelector {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub match_labels: Option<BTreeMap<String, String>>,
}

#[derive(Deserialize, Serialize, Clone, Debug, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct IngressRule {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from_endpoints: Option<Vec<EndpointSelector>>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub to_ports: Option<Vec<PortRule>>,
}

#[derive(Deserialize, Serialize, Clone, Debug, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct EgressRule {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to_endpoints: Option<Vec<EndpointSelector>>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub to_ports: Option<Vec<PortRule>>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub to_entities: Option<Vec<String>>,
}

#[derive(Deserialize, Serialize, Clone, Debug, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct PortRule {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ports: Option<Vec<PortProtocol>>,
}

#[derive(Deserialize, Serialize, Clone, Debug, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct PortProtocol {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub port: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub protocol: Option<String>,
}
