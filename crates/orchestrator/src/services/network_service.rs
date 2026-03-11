use crate::domain::network::{
    CiliumNetworkPolicy, CiliumNetworkPolicySpec, EgressRule, EndpointSelector, NetworkPolicy,
    NetworkPolicyResponse, PortProtocol, PortRule,
};
use k8s_openapi::apimachinery::pkg::apis::meta::v1::ObjectMeta;
use kube::{
    Client,
    api::{Api, DeleteParams, ListParams, PostParams},
};
use std::collections::BTreeMap;

#[derive(Clone)]
pub struct NetworkService {
    client: Client,
    namespace: String,
}

impl NetworkService {
    pub fn new(client: Client, namespace: String) -> Self {
        Self { client, namespace }
    }

    pub async fn block_connectivity(
        &self,
        source_node: &str,
        destination_node: &str,
    ) -> Result<NetworkPolicyResponse, String> {
        let policy_api: Api<CiliumNetworkPolicy> =
            Api::namespaced(self.client.clone(), &self.namespace);

        let policy_name_str = self.policy_name("block", source_node, destination_node);
        for (src, dst) in self.bidirectional_pairs(source_node, destination_node) {
            let directional_policy_name = self.policy_name("block", src, dst);
            let policy =
                self.build_block_policy(&directional_policy_name, src, dst, &self.namespace);
            self.create_or_replace_policy(&policy_api, &policy).await?;
        }

        Ok(NetworkPolicyResponse {
            policy_name: policy_name_str.clone(),
            status: "Applied".into(),
            message: format!(
                "Blocked connectivity between {} and {} on P2P port (bidirectional)",
                source_node, destination_node
            ),
        })
    }

    pub async fn add_latency(
        &self,
        source_node: &str,
        destination_node: &str,
        latency_ms: u32,
    ) -> Result<NetworkPolicyResponse, String> {
        let policy_api: Api<CiliumNetworkPolicy> =
            Api::namespaced(self.client.clone(), &self.namespace);

        let policy_name_str = self.policy_name("latency", source_node, destination_node);
        for (src, dst) in self.bidirectional_pairs(source_node, destination_node) {
            let directional_policy_name = self.policy_name("latency", src, dst);
            let policy = self.build_latency_policy(
                &directional_policy_name,
                src,
                dst,
                latency_ms,
                &self.namespace,
            );
            self.create_or_replace_policy(&policy_api, &policy).await?;
        }

        Ok(NetworkPolicyResponse {
            policy_name: policy_name_str.clone(),
            status: "Applied".into(),
            message: format!(
                "Added {}ms latency between {} and {} (bidirectional) - enforced by network chaos controller",
                latency_ms, source_node, destination_node
            ),
        })
    }

    pub async fn add_packet_loss(
        &self,
        source_node: &str,
        destination_node: &str,
        loss_percent: u32,
    ) -> Result<NetworkPolicyResponse, String> {
        let policy_api: Api<CiliumNetworkPolicy> =
            Api::namespaced(self.client.clone(), &self.namespace);

        let policy_name_str = self.policy_name("packet-loss", source_node, destination_node);
        for (src, dst) in self.bidirectional_pairs(source_node, destination_node) {
            let directional_policy_name = self.policy_name("packet-loss", src, dst);
            let policy = self.build_packet_loss_policy(
                &directional_policy_name,
                src,
                dst,
                loss_percent,
                &self.namespace,
            );
            self.create_or_replace_policy(&policy_api, &policy).await?;
        }

        Ok(NetworkPolicyResponse {
            policy_name: policy_name_str.clone(),
            status: "Applied".into(),
            message: format!(
                "Added {}% packet loss between {} and {} (bidirectional) - enforced by network chaos controller",
                loss_percent, source_node, destination_node
            ),
        })
    }

    pub async fn list_network_policies(&self) -> Result<Vec<NetworkPolicy>, String> {
        let policy_api: Api<CiliumNetworkPolicy> =
            Api::namespaced(self.client.clone(), &self.namespace);

        let policies = policy_api
            .list(&ListParams::default())
            .await
            .map_err(|e| e.to_string())?
            .items
            .into_iter()
            .filter_map(|p| {
                let metadata = p.metadata;
                let name = metadata.name?;
                let labels = metadata.labels?;

                // Only return policies created by our orchestrator
                if !labels.contains_key("policy-type") {
                    return None;
                }

                let policy_type = labels.get("policy-type")?.clone();
                let source_node = labels.get("source-node")?.clone();
                let destination_node = labels.get("destination-node")?.clone();

                let details = match policy_type.as_str() {
                    "latency" => metadata.annotations.and_then(|a| {
                        a.get("network.chaos/latency-ms")
                            .map(|v| format!("{}ms", v))
                    }),
                    "packet-loss" => metadata.annotations.and_then(|a| {
                        a.get("network.chaos/packet-loss-percent")
                            .map(|v| format!("{}%", v))
                    }),
                    _ => None,
                };

                Some(NetworkPolicy {
                    name,
                    policy_type,
                    source_node,
                    destination_node,
                    details,
                })
            })
            .collect();

        Ok(policies)
    }

    pub async fn delete_network_policy(&self, name: &str) -> Result<(), String> {
        let policy_api: Api<CiliumNetworkPolicy> =
            Api::namespaced(self.client.clone(), &self.namespace);

        let counterpart_name = match policy_api.get(name).await {
            Ok(policy) => Ok(policy.metadata.labels.and_then(|labels| {
                let policy_type = labels.get("policy-type")?;
                let source = labels.get("source-node")?;
                let destination = labels.get("destination-node")?;
                let policy_prefix = Self::policy_prefix_from_label(policy_type)?;
                Some(self.policy_name(policy_prefix, destination, source))
            })),
            Err(kube::Error::Api(e)) if e.code == 404 => Err("Policy not found".into()),
            Err(e) => Err(e.to_string()),
        }?;

        match policy_api.delete(name, &DeleteParams::default()).await {
            Ok(_) => {}
            Err(kube::Error::Api(e)) if e.code == 404 => return Err("Policy not found".into()),
            Err(e) => return Err(e.to_string()),
        }

        if let Some(counterpart) = counterpart_name {
            if counterpart != name {
                match policy_api
                    .delete(&counterpart, &DeleteParams::default())
                    .await
                {
                    Ok(_) => {}
                    Err(kube::Error::Api(e)) if e.code == 404 => {}
                    Err(e) => return Err(e.to_string()),
                }
            }
        }

        Ok(())
    }

    pub async fn clear_all_policies(&self) -> Result<(), String> {
        let policy_api: Api<CiliumNetworkPolicy> =
            Api::namespaced(self.client.clone(), &self.namespace);

        // List all policies with our labels
        let policies = policy_api
            .list(&ListParams::default())
            .await
            .map_err(|e| e.to_string())?;

        for policy in policies.items {
            if let Some(name) = policy.metadata.name {
                // Check if it's our policy
                if policy
                    .metadata
                    .labels
                    .as_ref()
                    .and_then(|l| l.get("policy-type"))
                    .is_some()
                {
                    policy_api
                        .delete(&name, &DeleteParams::default())
                        .await
                        .ok();
                }
            }
        }

        Ok(())
    }

    // Helper functions

    fn policy_name(&self, policy_type: &str, source: &str, destination: &str) -> String {
        format!("{}-{}-to-{}", policy_type, source, destination)
    }

    fn bidirectional_pairs<'a>(
        &self,
        source: &'a str,
        destination: &'a str,
    ) -> Vec<(&'a str, &'a str)> {
        if source == destination {
            vec![(source, destination)]
        } else {
            vec![(source, destination), (destination, source)]
        }
    }

    fn policy_prefix_from_label(policy_type: &str) -> Option<&'static str> {
        match policy_type {
            "connectivity-block" => Some("block"),
            "latency" => Some("latency"),
            "packet-loss" => Some("packet-loss"),
            _ => None,
        }
    }

    async fn create_or_replace_policy(
        &self,
        policy_api: &Api<CiliumNetworkPolicy>,
        policy: &CiliumNetworkPolicy,
    ) -> Result<(), String> {
        let policy_name = policy
            .metadata
            .name
            .as_deref()
            .ok_or_else(|| "Policy name is required".to_string())?;

        match policy_api.create(&PostParams::default(), policy).await {
            Ok(_) => Ok(()),
            Err(kube::Error::Api(e)) if e.code == 409 => {
                policy_api
                    .delete(policy_name, &DeleteParams::default())
                    .await
                    .map_err(|e| e.to_string())?;
                policy_api
                    .create(&PostParams::default(), policy)
                    .await
                    .map_err(|e| e.to_string())?;
                Ok(())
            }
            Err(e) => Err(e.to_string()),
        }
    }

    fn node_selector(&self, node_name: &str) -> EndpointSelector {
        let mut labels = BTreeMap::new();
        labels.insert("app".to_string(), node_name.to_string());
        EndpointSelector {
            match_labels: Some(labels),
        }
    }

    fn build_block_policy(
        &self,
        policy_name: &str,
        source_node: &str,
        destination_node: &str,
        namespace: &str,
    ) -> CiliumNetworkPolicy {
        let mut labels = BTreeMap::new();
        labels.insert("policy-type".to_string(), "connectivity-block".to_string());
        labels.insert("source-node".to_string(), source_node.to_string());
        labels.insert("destination-node".to_string(), destination_node.to_string());

        CiliumNetworkPolicy {
            metadata: ObjectMeta {
                name: Some(policy_name.to_string()),
                namespace: Some(namespace.to_string()),
                labels: Some(labels),
                ..Default::default()
            },
            spec: CiliumNetworkPolicySpec {
                // Apply to source node
                endpoint_selector: Some(self.node_selector(source_node)),
                ingress: None,
                // Block egress to destination node on P2P port
                // Allow all other traffic (default allow)
                egress: Some(vec![EgressRule {
                    to_endpoints: None,
                    to_ports: None,
                    to_entities: Some(vec!["all".to_string()]),
                }]),
                // Explicitly deny to destination on P2P port
                egress_deny: Some(vec![EgressRule {
                    to_endpoints: Some(vec![self.node_selector(destination_node)]),
                    to_ports: Some(vec![PortRule {
                        ports: Some(vec![PortProtocol {
                            port: Some("30333".to_string()),
                            protocol: Some("TCP".to_string()),
                        }]),
                    }]),
                    to_entities: None,
                }]),
            },
        }
    }

    fn build_latency_policy(
        &self,
        policy_name: &str,
        source_node: &str,
        destination_node: &str,
        latency_ms: u32,
        namespace: &str,
    ) -> CiliumNetworkPolicy {
        let mut labels = BTreeMap::new();
        labels.insert("policy-type".to_string(), "latency".to_string());
        labels.insert("source-node".to_string(), source_node.to_string());
        labels.insert("destination-node".to_string(), destination_node.to_string());

        let mut annotations = BTreeMap::new();
        annotations.insert("network.chaos/enabled".to_string(), "true".to_string());
        annotations.insert(
            "network.chaos/latency-ms".to_string(),
            latency_ms.to_string(),
        );
        annotations.insert(
            "network.chaos/target-node".to_string(),
            destination_node.to_string(),
        );

        CiliumNetworkPolicy {
            metadata: ObjectMeta {
                name: Some(policy_name.to_string()),
                namespace: Some(namespace.to_string()),
                labels: Some(labels),
                annotations: Some(annotations),
                ..Default::default()
            },
            spec: CiliumNetworkPolicySpec {
                endpoint_selector: Some(self.node_selector(source_node)),
                ingress: None,
                // Mark traffic to destination (but don't block it)
                egress: Some(vec![EgressRule {
                    to_endpoints: Some(vec![self.node_selector(destination_node)]),
                    to_ports: Some(vec![PortRule {
                        ports: Some(vec![PortProtocol {
                            port: Some("30333".to_string()),
                            protocol: Some("TCP".to_string()),
                        }]),
                    }]),
                    to_entities: None,
                }]),
                egress_deny: None,
            },
        }
    }

    fn build_packet_loss_policy(
        &self,
        policy_name: &str,
        source_node: &str,
        destination_node: &str,
        loss_percent: u32,
        namespace: &str,
    ) -> CiliumNetworkPolicy {
        let mut labels = BTreeMap::new();
        labels.insert("policy-type".to_string(), "packet-loss".to_string());
        labels.insert("source-node".to_string(), source_node.to_string());
        labels.insert("destination-node".to_string(), destination_node.to_string());

        let mut annotations = BTreeMap::new();
        annotations.insert("network.chaos/enabled".to_string(), "true".to_string());
        annotations.insert(
            "network.chaos/packet-loss-percent".to_string(),
            loss_percent.to_string(),
        );
        annotations.insert(
            "network.chaos/target-node".to_string(),
            destination_node.to_string(),
        );

        CiliumNetworkPolicy {
            metadata: ObjectMeta {
                name: Some(policy_name.to_string()),
                namespace: Some(namespace.to_string()),
                labels: Some(labels),
                annotations: Some(annotations),
                ..Default::default()
            },
            spec: CiliumNetworkPolicySpec {
                endpoint_selector: Some(self.node_selector(source_node)),
                ingress: None,
                egress: Some(vec![EgressRule {
                    to_endpoints: Some(vec![self.node_selector(destination_node)]),
                    to_ports: Some(vec![PortRule {
                        ports: Some(vec![PortProtocol {
                            port: Some("30333".to_string()),
                            protocol: Some("TCP".to_string()),
                        }]),
                    }]),
                    to_entities: None,
                }]),
                egress_deny: None,
            },
        }
    }
}
