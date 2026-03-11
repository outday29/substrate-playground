use crate::services::db_service::DatabaseService;
use crate::services::network_service::NetworkService;
use crate::services::node_service::NodeService;
use std::sync::Arc;

pub mod network_handlers;
pub mod node_handlers;

#[derive(Clone)]
pub struct AppState {
    pub node_service: Arc<NodeService>,
    pub network_service: Arc<NetworkService>,
    pub db_service: Arc<DatabaseService>,
}
