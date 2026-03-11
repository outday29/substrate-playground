use crate::domain::network_keys::{self, NetworkKey};
use crate::domain::node::{
    InsertKeyRequest, NodeInfo, NodeResponse, NodeSpec, NodeStatus, RegisterValidatorRequest,
};
use crate::services::db_service::DatabaseService;
use k8s_openapi::api::apps::v1::{StatefulSet, StatefulSetSpec};
use k8s_openapi::api::core::v1::{
    Container, ContainerPort, PersistentVolumeClaim, PodSpec, PodTemplateSpec, Service,
    ServicePort, ServiceSpec, VolumeMount, VolumeResourceRequirements,
};
use k8s_openapi::apimachinery::pkg::api::resource::Quantity;
use k8s_openapi::apimachinery::pkg::apis::meta::v1::{LabelSelector, ObjectMeta};
use kube::{
    Client,
    api::{Api, DeleteParams, ListParams, Patch, PatchParams, PostParams},
};
use serde_json::json;
use std::collections::BTreeMap;
use std::sync::Arc;
use subxt::OnlineClient;

#[derive(Clone)]
pub struct NodeService {
    client: Client,
    namespace: String,
}

impl NodeService {
    pub fn new(client: Client, namespace: String) -> Self {
        Self { client, namespace }
    }

    pub async fn create_node(&self, mut spec: NodeSpec) -> Result<NodeResponse, String> {
        if spec.name.is_none() {
            let new_name = format!("node-{}", uuid::Uuid::new_v4());
            spec.name = Some(new_name);
        }
        let name = spec.name.as_ref().unwrap();

        tracing::info!("Creating node: {:?}", spec);

        let sts_api: Api<StatefulSet> = Api::namespaced(self.client.clone(), &self.namespace);
        let svc_api: Api<Service> = Api::namespaced(self.client.clone(), &self.namespace);

        // 1. Create StatefulSet
        let sts = self.build_statefulset(&spec);
        sts_api
            .create(&PostParams::default(), &sts)
            .await
            .map_err(|e| e.to_string())?;

        // 2. Create Service
        let svc = self.build_service(&spec);
        svc_api
            .create(&PostParams::default(), &svc)
            .await
            .map_err(|e| e.to_string())?;

        let rpc_url = format!("ws://{}.{}.svc.cluster.local:9944", name, self.namespace);
        let bootnode = format!(
            "/dns4/{}-0.{}.{}.svc.cluster.local/tcp/30333/p2p/{{PEER_ID}}",
            name, name, self.namespace
        );
        let forward_command = format!("just node-forward {} 9944", name);
        let message = format!(
            "Node {} created. To connect locally, run: '{}' and use 'ws://localhost:9944'. Bootnode address template provided in 'bootnode' field.",
            name, forward_command
        );

        Ok(NodeResponse {
            name: name.clone(),
            status: "Accepted".into(),
            message,
            rpc_url,
            bootnode,
            forward_command,
        })
    }

    pub async fn list_nodes(&self) -> Result<Vec<NodeStatus>, String> {
        let sts_api: Api<StatefulSet> = Api::namespaced(self.client.clone(), &self.namespace);

        let list_params = ListParams::default().labels(
            "app.kubernetes.io/name=substrate-node,app.kubernetes.io/managed-by=orchestrator",
        );
        let list = sts_api
            .list(&list_params)
            .await
            .map_err(|e| e.to_string())?;

        let nodes = list
            .items
            .into_iter()
            .filter_map(|sts| {
                let name = sts.metadata.name?;
                // Report the desired lifecycle state immediately after start/stop requests.
                let active = sts.spec.as_ref().and_then(|s| s.replicas).unwrap_or(0) > 0;

                let is_validator = sts
                    .spec
                    .as_ref()
                    .and_then(|spec| spec.template.spec.as_ref())
                    .and_then(|pod_spec| pod_spec.containers.first())
                    .and_then(|container| container.args.as_ref())
                    .map(|args| args.contains(&"--validator".to_string()))
                    .unwrap_or(false);

                Some(NodeStatus {
                    name,
                    active,
                    is_validator,
                })
            })
            .collect();

        Ok(nodes)
    }

    pub fn list_network_keys(&self) -> Vec<NetworkKey> {
        network_keys::get_predefined_keys()
    }

    pub async fn get_node(&self, name: &str) -> Result<NodeInfo, String> {
        let sts_api: Api<StatefulSet> = Api::namespaced(self.client.clone(), &self.namespace);

        let sts = sts_api
            .get(name)
            .await
            .map_err(|_| "Node not found".to_string())?;

        let active = sts.spec.as_ref().and_then(|s| s.replicas).unwrap_or(0) > 0;

        let peer_id = None;
        let rpc_url = format!("ws://{}.{}.svc.cluster.local:9944", name, self.namespace);
        let bootnode = Some(format!(
            "/dns4/{}-0.{}.{}.svc.cluster.local/tcp/30333/p2p/{{PEER_ID}}",
            name, name, self.namespace
        ));

        Ok(NodeInfo {
            name: name.to_string(),
            active,
            peer_id,
            bootnode,
            rpc_url,
        })
    }

    pub async fn stop_node(&self, name: &str) -> Result<(), String> {
        tracing::info!("Stopping node: {}", name);
        self.set_node_replicas(name, 0).await
    }

    pub async fn start_node(&self, name: &str) -> Result<(), String> {
        tracing::info!("Starting node: {}", name);
        self.set_node_replicas(name, 1).await
    }

    pub async fn restart_node(&self, name: &str) -> Result<(), String> {
        tracing::info!("Restarting node: {}", name);
        self.set_node_replicas(name, 0).await?;
        self.set_node_replicas(name, 1).await
    }

    async fn set_node_replicas(&self, name: &str, replicas: i32) -> Result<(), String> {
        let sts_api: Api<StatefulSet> = Api::namespaced(self.client.clone(), &self.namespace);

        let patch = json!({
            "spec": {
                "replicas": replicas
            }
        });

        match sts_api
            .patch(name, &PatchParams::default(), &Patch::Merge(patch))
            .await
        {
            Ok(_) => {
                tracing::info!("Set node {} replicas to {}", name, replicas);
                Ok(())
            }
            Err(kube::Error::Api(e)) if e.code == 404 => Err("Node not found".to_string()),
            Err(e) => Err(e.to_string()),
        }
    }

    pub async fn delete_node(&self, name: &str) -> Result<(), String> {
        tracing::info!("Deleting node: {}", name);
        let sts_api: Api<StatefulSet> = Api::namespaced(self.client.clone(), &self.namespace);
        let svc_api: Api<Service> = Api::namespaced(self.client.clone(), &self.namespace);

        let mut found = false;

        // Delete StatefulSet
        tracing::debug!("Deleting StatefulSet: {}", name);
        match sts_api.delete(name, &DeleteParams::default()).await {
            Ok(_) => {
                tracing::info!("StatefulSet {} deleted successfully", name);
                found = true;
            }
            Err(kube::Error::Api(e)) if e.code == 404 => {
                tracing::warn!("StatefulSet {} not found", name);
            }
            Err(e) => {
                tracing::error!("Failed to delete StatefulSet {}: {}", name, e);
                return Err(e.to_string());
            }
        }

        tracing::debug!("Deleting Service: {}", name);
        match svc_api.delete(name, &DeleteParams::default()).await {
            Ok(_) => {
                tracing::info!("Service {} deleted successfully", name);
                found = true;
            }
            Err(kube::Error::Api(e)) if e.code == 404 => {
                tracing::warn!("Service {} not found", name);
            }
            Err(e) => {
                tracing::warn!("Failed to delete Service {}: {}", name, e);
            }
        }

        // Delete PVC
        let pvc_api: Api<PersistentVolumeClaim> =
            Api::namespaced(self.client.clone(), &self.namespace);
        let pvc_name = format!("data-{}-0", name);
        tracing::debug!("Deleting PVC: {}", pvc_name);
        match pvc_api.delete(&pvc_name, &DeleteParams::default()).await {
            Ok(_) => {
                tracing::info!("PVC {} deleted successfully", pvc_name);
                found = true;
            }
            Err(kube::Error::Api(e)) if e.code == 404 => {
                tracing::warn!("PVC {} not found", pvc_name);
            }
            Err(e) => {
                tracing::error!("Failed to delete PVC {}: {}", pvc_name, e);
            }
        }

        if !found {
            return Err("Node not found".to_string());
        }

        Ok(())
    }

    pub async fn insert_keys(
        &self,
        name: &str,
        payload: InsertKeyRequest,
        db_service: std::sync::Arc<crate::services::db_service::DatabaseService>,
    ) -> Result<String, String> {
        tracing::info!("Received insert_keys request for node: {}", name);
        tracing::info!("Payload: {:?}", payload);

        let rpc_url = format!("http://{}.{}.svc.cluster.local:9944", name, self.namespace);
        let client = reqwest::Client::new();

        let mut keys_to_insert = Vec::new();

        if let Some(identity) = &payload.identity {
            tracing::info!("Identity provided: {}, deriving keys...", identity);

            // Aura (Sr25519)
            let aura_keyring = match identity.as_str() {
                "Alice" => Some(sp_keyring::Sr25519Keyring::Alice),
                "Bob" => Some(sp_keyring::Sr25519Keyring::Bob),
                "Charlie" => Some(sp_keyring::Sr25519Keyring::Charlie),
                "Dave" => Some(sp_keyring::Sr25519Keyring::Dave),
                "Eve" => Some(sp_keyring::Sr25519Keyring::Eve),
                "Ferdie" => Some(sp_keyring::Sr25519Keyring::Ferdie),
                _ => None,
            };

            // Grandpa (Ed25519)
            let gran_keyring = match identity.as_str() {
                "Alice" => Some(sp_keyring::Ed25519Keyring::Alice),
                "Bob" => Some(sp_keyring::Ed25519Keyring::Bob),
                "Charlie" => Some(sp_keyring::Ed25519Keyring::Charlie),
                "Dave" => Some(sp_keyring::Ed25519Keyring::Dave),
                "Eve" => Some(sp_keyring::Ed25519Keyring::Eve),
                "Ferdie" => Some(sp_keyring::Ed25519Keyring::Ferdie),
                _ => None,
            };

            if let (Some(aura), Some(gran)) = (aura_keyring, gran_keyring) {
                use hex;
                use sp_core::Pair;

                // Aura Param
                let aura_pub = hex::encode(aura.pair().public().as_ref() as &[u8]);
                let aura_suri = String::from_utf8(aura.to_seed().into())
                    .unwrap_or_else(|_| format!("//{}", identity));

                keys_to_insert.push(json!({
                    "jsonrpc": "2.0",
                    "method": "author_insertKey",
                    "params": ["aura", aura_suri, format!("0x{}", aura_pub)],
                    "id": 1
                }));

                // Gran Param
                let gran_pub = hex::encode(gran.pair().public().as_ref() as &[u8]);
                let gran_suri = String::from_utf8(gran.to_seed().into())
                    .unwrap_or_else(|_| format!("//{}", identity));

                keys_to_insert.push(json!({
                    "jsonrpc": "2.0",
                    "method": "author_insertKey",
                    "params": ["gran", gran_suri, format!("0x{}", gran_pub)],
                    "id": 2
                }));
            } else {
                return Err(format!("Unknown identity: {}", identity));
            }
        } else {
            // Fallback to manual raw params
            if payload.key_type.is_none() || payload.suri.is_none() || payload.public_key.is_none()
            {
                return Err(
                    "Missing required fields: key_type, suri, public_key (or identity)".to_string(),
                );
            }

            keys_to_insert.push(json!({
                "jsonrpc": "2.0",
                "method": "author_insertKey",
                "params": [payload.key_type, payload.suri, payload.public_key],
                "id": 1
            }));
        }

        for (i, rpc_body) in keys_to_insert.iter().enumerate() {
            tracing::info!("Sending RPC {} to {}: {}", i + 1, rpc_url, rpc_body);

            let res = client
                .post(&rpc_url)
                .json(rpc_body)
                .send()
                .await
                .map_err(|e| format!("Failed to call RPC: {}", e))?;

            if !res.status().is_success() {
                let status = res.status();
                let body = res.text().await.unwrap_or_default();
                tracing::error!(
                    "RPC call failed with HTTP status: {}, body: {}",
                    status,
                    body
                );
                return Err(format!("RPC call failed with status: {}", status));
            }

            let body: serde_json::Value = res
                .json()
                .await
                .map_err(|e| format!("Failed to parse RPC response: {}", e))?;

            tracing::info!("RPC response: {}", body);

            if let Some(error) = body.get("error") {
                tracing::error!("RPC returned error: {:?}", error);
                return Err(format!("RPC returned error: {}", error));
            }
        }

        // Record insertion in database if an identity was provided
        if let Some(identity) = &payload.identity {
            if let Err(e) = db_service.insert_key(name, identity).await {
                tracing::error!("Failed to record key insertion in database: {}", e);
                // We still return success for the RPC call itself, but log the DB error.
            } else {
                tracing::info!("Recorded key insertion for identity: {} in db", identity);
            }
        }

        Ok("Keys inserted successfully".to_string())
    }

    pub async fn register_validator(
        &self,
        name: &str,
        payload: RegisterValidatorRequest,
        db_service: Arc<DatabaseService>,
    ) -> Result<String, String> {
        let rpc_url = format!("ws://{}.{}.svc.cluster.local:9944", name, self.namespace);
        tracing::info!(
            "Received register_validator request for node: {}, identity: {}",
            name,
            payload.identity
        );

        // 1. Derive AccountId for the validator
        let keyring = match payload.identity.as_str() {
            "Alice" => sp_keyring::Sr25519Keyring::Alice,
            "Bob" => sp_keyring::Sr25519Keyring::Bob,
            "Charlie" => sp_keyring::Sr25519Keyring::Charlie,
            "Dave" => sp_keyring::Sr25519Keyring::Dave,
            "Eve" => sp_keyring::Sr25519Keyring::Eve,
            "Ferdie" => sp_keyring::Sr25519Keyring::Ferdie,
            _ => {
                return Err("Unknown identity".into());
            }
        };
        let account_id: sp_core::crypto::AccountId32 = keyring.to_account_id();

        // 2. Connect to node with subxt
        let client = OnlineClient::<subxt::SubstrateConfig>::from_insecure_url(&rpc_url)
            .await
            .map_err(|e| format!("Failed to connect to node: {}", e))?;

        // Ensure the selected node is actually running the requested validator keys.
        let inserted_keys = db_service
            .get_keys(name)
            .await
            .map_err(|e| format!("Failed to read inserted keys for {}: {}", name, e))?;
        if !inserted_keys.iter().any(|identity| identity == &payload.identity) {
            return Err(format!(
                "Validation failed: node {} does not have session keys inserted for identity {}. Insert keys for that identity on this node before registering it.",
                name, payload.identity
            ));
        }

        // Avoid submitting a duplicate membership change when the validator is already registered.
        let membership_storage = subxt::dynamic::storage("Membership", "Members", vec![]);
        let membership_value = client
            .storage()
            .at_latest()
            .await
            .map_err(|e| format!("Failed to fetch latest block: {}", e))?
            .fetch(&membership_storage)
            .await
            .map_err(|e| format!("Failed to fetch current membership: {}", e))?;

        if let Some(value) = membership_value {
            let members: Vec<[u8; 32]> = value
                .as_type()
                .map_err(|e| format!("Failed to decode current membership: {}", e))?;
            let account_id_bytes = *<sp_core::crypto::AccountId32 as AsRef<[u8; 32]>>::as_ref(
                &account_id,
            );
            let is_registered = members.into_iter().any(|member| member == account_id_bytes);
            if is_registered {
                return Err(format!(
                    "Validation failed: validator {} ({}) is already registered in Membership.",
                    payload.identity, account_id
                ));
            }
        }

        // 3. Prepare Alice (Sudo) signer
        let alice = subxt_signer::sr25519::dev::alice();

        // 4. Construct Membership.add_member call
        let account_id_bytes: &[u8; 32] = account_id.as_ref();

        // The Membership pallet expects the Address type (MultiAddress), represented as a Variant enum.
        // We wrap the raw AccountId type in an unnamed variant "Id" (matching MultiAddress::Id).
        let account_id_val = subxt::dynamic::Value::from_bytes(account_id_bytes);
        let multi_address_val = subxt::dynamic::Value::unnamed_variant("Id", vec![account_id_val]);

        let add_member_inner =
            subxt::dynamic::Value::named_variant("add_member", vec![("who", multi_address_val)]);

        // Wrap in Pallet variant (Membership) - usually an unnamed (tuple) variant containing the Call enum
        let call_value =
            subxt::dynamic::Value::unnamed_variant("Membership", vec![add_member_inner]);

        // 5. Wrap in Sudo.sudo
        let sudo_call = subxt::dynamic::tx("Sudo", "sudo", vec![call_value]);

        // 6. Submit and wait for finalization
        let mut tx_progress = client
            .tx()
            .sign_and_submit_then_watch_default(&sudo_call, &alice)
            .await
            .map_err(|e| format!("Transaction failed: {:?}", e))?;

        let in_block = tokio::time::timeout(std::time::Duration::from_secs(30), async {
            while let Some(status) = tx_progress.next().await {
                match status.map_err(|e| format!("Transaction status stream failed: {:?}", e))? {
                    subxt::tx::TxStatus::InBestBlock(in_block)
                    | subxt::tx::TxStatus::InFinalizedBlock(in_block) => return Ok(in_block),
                    subxt::tx::TxStatus::Invalid { message } => {
                        return Err(format!("Transaction invalid: {}", message));
                    }
                    subxt::tx::TxStatus::Dropped { message } => {
                        return Err(format!("Transaction dropped: {}", message));
                    }
                    subxt::tx::TxStatus::Error { message } => {
                        return Err(format!("Transaction error: {}", message));
                    }
                    _ => continue,
                }
            }

            Err("Transaction progress stream ended before the extrinsic reached a block".into())
        })
        .await
        .map_err(|_| {
            "Transaction timed out before reaching a block. The chain may be stalled.".to_string()
        })??;

        in_block
            .wait_for_success()
            .await
            .map_err(|e| format!("In-block execution failed: {:?}", e))?;

        Ok(format!(
            "Validator {} ({}) registered successfully via Sudo and was included in a block",
            payload.identity, account_id
        ))
    }

    pub async fn add_reserved_peers(
        &self,
        name: &str,
        peers: Vec<String>,
    ) -> Result<String, String> {
        let rpc_url = format!("http://{}.{}.svc.cluster.local:9944", name, self.namespace);
        let client = reqwest::Client::new();
        let mut success_count = 0;

        for peer in peers {
            let peer_addr = if peer.starts_with("/") {
                peer
            } else {
                // Resolve node name to multiaddr
                // We need to fetch the node info to get the peer ID, but that requires calling the node's RPC
                // "system_localPeerId"
                let peer_rpc_url =
                    format!("http://{}.{}.svc.cluster.local:9944", peer, self.namespace);

                let peer_id_res = client
                    .post(&peer_rpc_url)
                    .json(&json!({
                        "jsonrpc": "2.0",
                        "method": "system_localPeerId",
                        "params": [],
                        "id": 1
                    }))
                    .send()
                    .await
                    .map_err(|e| format!("Failed to contact peer {}: {}", peer, e))?;

                let peer_id_body: serde_json::Value = peer_id_res
                    .json()
                    .await
                    .map_err(|e| format!("Failed to parse peer response from {}: {}", peer, e))?;

                let peer_id = peer_id_body
                    .get("result")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| format!("Could not get peer ID for {}", peer))?;

                format!(
                    "/dns4/{}-0.{}.{}.svc.cluster.local/tcp/30333/p2p/{}",
                    peer, peer, self.namespace, peer_id
                )
            };

            tracing::info!("Adding reserved peer to {}: {}", name, peer_addr);

            let res = client
                .post(&rpc_url)
                .json(&json!({
                    "jsonrpc": "2.0",
                    "method": "system_addReservedPeer",
                    "params": [peer_addr],
                    "id": 1
                }))
                .send()
                .await
                .map_err(|e| format!("Failed to call addReservedPeer: {}", e))?;

            if !res.status().is_success() {
                return Err(format!("RPC call failed: {}", res.status()));
            }

            success_count += 1;
        }

        Ok(format!(
            "Successfully added {} reserved peers",
            success_count
        ))
    }

    pub async fn get_reserved_peers(&self, name: &str) -> Result<Vec<String>, String> {
        let rpc_url = format!("http://{}.{}.svc.cluster.local:9944", name, self.namespace);
        let client = reqwest::Client::new();

        let res = client
            .post(&rpc_url)
            .json(&serde_json::json!({
                "jsonrpc": "2.0",
                "method": "system_reservedPeers",
                "params": [],
                "id": 1
            }))
            .send()
            .await
            .map_err(|e| format!("Failed to call system_reservedPeers: {}", e))?;

        if !res.status().is_success() {
            return Err(format!("RPC call failed: {}", res.status()));
        }

        let body: serde_json::Value = res
            .json()
            .await
            .map_err(|e| format!("Failed to parse response: {}", e))?;

        let peers = body["result"]
            .as_array()
            .unwrap_or(&vec![])
            .iter()
            .filter_map(|v| v.as_str().map(String::from))
            .collect();

        Ok(peers)
    }

    pub async fn get_local_peer_id(&self, name: &str) -> Result<String, String> {
        let rpc_url = format!("http://{}.{}.svc.cluster.local:9944", name, self.namespace);
        let client = reqwest::Client::new();

        let res = client
            .post(&rpc_url)
            .json(&json!({
                "jsonrpc": "2.0",
                "method": "system_localPeerId",
                "params": [],
                "id": 1
            }))
            .send()
            .await
            .map_err(|e| format!("Failed to call system_localPeerId: {}", e))?;

        if !res.status().is_success() {
            return Err(format!("RPC call failed: {}", res.status()));
        }

        let body: serde_json::Value = res
            .json()
            .await
            .map_err(|e| format!("Failed to parse response: {}", e))?;

        let peer_id = body
            .get("result")
            .and_then(|v| v.as_str())
            .ok_or_else(|| format!("Could not get peer ID for {}", name))?;

        Ok(peer_id.to_string())
    }

    pub async fn get_peers(&self, name: &str) -> Result<Vec<String>, String> {
        let rpc_url = format!("http://{}.{}.svc.cluster.local:9944", name, self.namespace);
        let client = reqwest::Client::new();

        let res = client
            .post(&rpc_url)
            .json(&serde_json::json!({
                "jsonrpc": "2.0",
                "method": "system_peers",
                "params": [],
                "id": 1
            }))
            .send()
            .await
            .map_err(|e| format!("Failed to call system_peers: {}", e))?;

        if !res.status().is_success() {
            return Err(format!("RPC call failed: {}", res.status()));
        }

        let body: serde_json::Value = res
            .json()
            .await
            .map_err(|e| format!("Failed to parse response: {}", e))?;

        let peers = body["result"]
            .as_array()
            .unwrap_or(&vec![])
            .iter()
            .filter_map(|v| v.get("peerId").and_then(|id| id.as_str()).map(String::from))
            .collect();

        Ok(peers)
    }

    pub async fn get_active_validators(&self, node_name: &str) -> Result<Vec<String>, String> {
        let rpc_url = format!(
            "ws://{}.{}.svc.cluster.local:9944",
            node_name, self.namespace
        );

        let client = OnlineClient::<subxt::SubstrateConfig>::from_insecure_url(&rpc_url)
            .await
            .map_err(|e| format!("Failed to connect to node: {}", e))?;

        let storage_address = subxt::dynamic::storage("Session", "Validators", vec![]);

        let authorities_value = client
            .storage()
            .at_latest()
            .await
            .map_err(|e| format!("Failed to fetch latest block: {}", e))?
            .fetch(&storage_address)
            .await
            .map_err(|e| format!("Failed to fetch active validators: {}", e))?;

        if let Some(value) = authorities_value {
            // Decode as bytes first to avoid trait bound issues with AccountId32 directly
            let validator_bytes: Vec<[u8; 32]> = value
                .as_type()
                .map_err(|e| format!("Failed to decode validators: {}", e))?;

            let accounts: Vec<String> = validator_bytes
                .into_iter()
                .map(|bytes| sp_core::crypto::AccountId32::new(bytes).to_string())
                .collect();

            Ok(accounts)
        } else {
            Ok(vec![])
        }
    }

    fn build_statefulset(&self, spec: &NodeSpec) -> StatefulSet {
        let name = spec.name.as_ref().expect("Name should be present here");
        let mut labels = BTreeMap::new();
        labels.insert("app".into(), name.clone());
        labels.insert("app.kubernetes.io/name".into(), "substrate-node".into());
        labels.insert("app.kubernetes.io/managed-by".into(), "orchestrator".into());

        StatefulSet {
            metadata: ObjectMeta {
                name: Some(name.clone()),
                namespace: Some(self.namespace.to_string()),
                labels: Some(labels.clone()),
                ..Default::default()
            },
            spec: Some(StatefulSetSpec {
                replicas: Some(1),
                selector: LabelSelector {
                    match_labels: Some(labels.clone()),
                    ..Default::default()
                },
                service_name: name.clone(),
                template: PodTemplateSpec {
                    metadata: Some(ObjectMeta {
                        labels: Some(labels),
                        ..Default::default()
                    }),
                    spec: Some(PodSpec {
                        security_context: Some(k8s_openapi::api::core::v1::PodSecurityContext {
                            fs_group: Some(1000), // Match substrate user ID in Dockerfile
                            ..Default::default()
                        }),
                        containers: vec![Container {
                            name: "substrate-node".into(),
                            image: Some("substrate-node:latest".into()),
                            image_pull_policy: Some("IfNotPresent".into()), // Use local if available, otherwise try pull
                            env: None,
                            ports: Some(vec![
                                ContainerPort {
                                    container_port: 30333,
                                    name: Some("p2p".into()),
                                    ..Default::default()
                                },
                                ContainerPort {
                                    container_port: 9944,
                                    name: Some("rpc".into()),
                                    ..Default::default()
                                },
                                ContainerPort {
                                    container_port: 9615,
                                    name: Some("metrics".into()),
                                    ..Default::default()
                                },
                            ]),
                            volume_mounts: Some(vec![VolumeMount {
                                name: "data".into(),
                                mount_path: "/home/substrate/.local/share/substrate-node".into(),
                                ..Default::default()
                            }]),
                            args: Some({
                                let mut args = vec![
                                    "--rpc-external".into(),
                                    "--unsafe-rpc-external".into(),
                                    "--rpc-methods=Unsafe".into(),
                                    "--rpc-cors=all".into(),
                                    "--no-telemetry".into(),
                                    "--prometheus-external".into(),
                                    "--prometheus-port=9615".into(),
                                    "--listen-addr".into(),
                                    "/ip4/0.0.0.0/tcp/30333".into(),
                                    "--base-path".into(),
                                    "/home/substrate/.local/share/substrate-node".into(),
                                ];

                                // Add public address based on pod stable DNS name
                                // format: /dns4/<pod-name>.<service-name>.<namespace>.svc.cluster.local/tcp/30333
                                let public_addr = format!(
                                    "/dns4/{}-0.{}.{}.svc.cluster.local/tcp/30333",
                                    name, name, self.namespace
                                );
                                args.push("--name".into());
                                args.push(name.clone());
                                args.push("--public-addr".into());
                                args.push(public_addr.into());

                                if let Some(bootnodes) = &spec.bootnodes {
                                    for bn in bootnodes {
                                        args.push("--bootnodes".into());
                                        args.push(bn.clone());
                                    }
                                }

                                if let Some(key) = &spec.network_key {
                                    args.push("--node-key".into());
                                    args.push(key.clone());
                                    args.push("--node-key-type".into());
                                    args.push("ed25519".into());
                                }

                                if let Some(true) = spec.validator {
                                    args.push("--validator".into());
                                    args.push("--force-authoring".into());
                                    if spec.network_key.is_none() {
                                        args.push("--node-key-type".into());
                                        args.push("ed25519".into());
                                        // Allow automatic generation of the network key if it's missing (dev mode)
                                        args.push("--unsafe-force-node-key-generation".into());
                                    }
                                }

                                args
                            }),
                            ..Default::default()
                        }],
                        ..Default::default()
                    }),
                },
                volume_claim_templates: Some(vec![
                    k8s_openapi::api::core::v1::PersistentVolumeClaim {
                        metadata: ObjectMeta {
                            name: Some("data".into()),
                            ..Default::default()
                        },
                        spec: Some(k8s_openapi::api::core::v1::PersistentVolumeClaimSpec {
                            access_modes: Some(vec!["ReadWriteOnce".into()]),
                            resources: Some(VolumeResourceRequirements {
                                requests: Some({
                                    let mut requests = BTreeMap::new();
                                    requests.insert("storage".into(), Quantity("1Gi".into()));
                                    requests
                                }),
                                ..Default::default()
                            }),
                            ..Default::default()
                        }),
                        ..Default::default()
                    },
                ]),
                ..Default::default()
            }),
            ..Default::default()
        }
    }

    fn build_service(&self, spec: &NodeSpec) -> Service {
        let name = spec.name.as_ref().expect("Name should be present here");
        let mut labels = BTreeMap::new();
        labels.insert("app".into(), name.clone());
        labels.insert("app.kubernetes.io/name".into(), "substrate-node".into());
        labels.insert("app.kubernetes.io/managed-by".into(), "orchestrator".into());

        Service {
            metadata: ObjectMeta {
                name: Some(name.clone()),
                namespace: Some(self.namespace.to_string()),
                labels: Some(labels.clone()),
                ..Default::default()
            },
            spec: Some(ServiceSpec {
                selector: Some(labels),
                cluster_ip: Some("None".into()),
                ports: Some(vec![
                    ServicePort {
                        name: Some("p2p".into()),
                        port: 30333,
                        ..Default::default()
                    },
                    ServicePort {
                        name: Some("rpc".into()),
                        port: 9944,
                        ..Default::default()
                    },
                ]),
                ..Default::default()
            }),
            ..Default::default()
        }
    }
}
