use axum::{
    Router,
    routing::{delete, get, post},
};
use kube::Client;
use std::net::SocketAddr;
use std::sync::Arc;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};
use utoipa::OpenApi;
use utoipa_swagger_ui::SwaggerUi;

mod api;
mod domain;
mod services;

use api::{AppState, network_handlers, node_handlers};
use domain::{network, node};
use services::{network_service::NetworkService, node_service::NodeService};

#[derive(OpenApi)]
#[openapi(
    paths(
        node_handlers::health_check,
        node_handlers::create_node,
        node_handlers::list_nodes,
        node_handlers::get_node,
        node_handlers::stop_node,
        node_handlers::start_node,
        node_handlers::restart_node,
        node_handlers::delete_node,
        node_handlers::insert_keys,
        node_handlers::add_reserved_peers,
        node_handlers::register_validator,
        node_handlers::get_active_validators,
        network_handlers::block_connectivity,
        network_handlers::add_latency,
        network_handlers::add_packet_loss,
        network_handlers::delete_network_policy,
        network_handlers::clear_all_policies,
        node_handlers::get_reserved_peers,
        node_handlers::get_local_peer_id,
        node_handlers::get_peers,
    ),
    components(
        schemas(
            node::NodeSpec,
            node::NodeResponse,
            node::NodeStatus,
            node::ListNodesResponse,
            node::NodeInfo,
            node::InsertKeyRequest,
            node::AddReservedPeersRequest,
            node::RegisterValidatorRequest,
            network::BlockConnectivityRequest,
            network::LatencyRequest,
            network::PacketLossRequest,
            network::NetworkPolicyResponse,
            network::NetworkPolicy,
            network::ListPoliciesResponse,
            crate::domain::network_keys::NetworkKey
        )
    ),
    tags(
        (name = "orchestrator", description = "Blockchain Orchestrator API"),
        (name = "network", description = "Network Control API")
    )
)]
struct ApiDoc;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    // Load environment variables from .env file
    dotenvy::dotenv().ok();

    // Initialize tracing
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new(
            std::env::var("RUST_LOG")
                .unwrap_or_else(|_| "orchestrator=debug,tower_http=debug".into()),
        ))
        .with(tracing_subscriber::fmt::layer())
        .init();

    tracing::info!("Starting Orchestrator Server...");

    // Initialize K8s client
    let client = Client::try_default().await?;

    let namespace = std::env::var("K8S_NAMESPACE").unwrap_or_else(|_| "default".into());
    tracing::info!("Using namespace: {}", namespace);

    // Verify Dockerfile location for substrate-node
    let dockerfile_path = "docker/substrate-node/Dockerfile";
    if std::path::Path::new(dockerfile_path).exists() {
        tracing::info!("Verified Dockerfile location: {}", dockerfile_path);
    } else if std::path::Path::new("../../")
        .join(dockerfile_path)
        .exists()
    {
        tracing::info!("Verified Dockerfile location: ../../{}", dockerfile_path);
    }

    // Initialize Services
    let node_service = Arc::new(NodeService::new(client.clone(), namespace.clone()));
    let network_service = Arc::new(NetworkService::new(client.clone(), namespace.clone()));

    let db_url = std::env::var("DATABASE_URL")
        .unwrap_or_else(|_| "postgres://orchestrator:change-me@postgres:5432/playground".to_string());

    let db = crate::services::db_service::DatabaseService::new(&db_url)
        .await
        .expect("Failed to initialize database");

    db.init().await.expect("Failed to create database tables");

    let db_service = Arc::new(db);

    let state = Arc::new(AppState {
        node_service,
        network_service,
        db_service,
    });

    // Build our application with a route
    let app = Router::new()
        .merge(SwaggerUi::new("/swagger-ui").url("/api-docs/openapi.json", ApiDoc::openapi()))
        .route("/", get(|| async { "Blockchain Orchestrator API" }))
        .route("/health", get(node_handlers::health_check))
        .route("/nodes", post(node_handlers::create_node))
        .route("/nodes", get(node_handlers::list_nodes))
        .route("/network-keys", get(node_handlers::list_network_keys))
        .route("/nodes/:name", get(node_handlers::get_node))
        .route("/nodes/:name/stop", post(node_handlers::stop_node))
        .route("/nodes/:name/start", post(node_handlers::start_node))
        .route("/nodes/:name/restart", post(node_handlers::restart_node))
        .route("/nodes/:name", delete(node_handlers::delete_node))
        .route("/nodes/:name/keys", post(node_handlers::insert_keys))
        .route("/nodes/:name/keys", get(node_handlers::get_inserted_keys))
        .route(
            "/nodes/:name/peers",
            post(node_handlers::add_reserved_peers),
        )
        .route(
            "/nodes/:name/reserved-peers",
            get(node_handlers::get_reserved_peers),
        )
        .route(
            "/nodes/:name/local-peer-id",
            get(node_handlers::get_local_peer_id),
        )
        .route("/nodes/:name/peers", get(node_handlers::get_peers))
        .route(
            "/nodes/:name/register",
            post(node_handlers::register_validator),
        )
        .route(
            "/nodes/:name/active-validators",
            get(node_handlers::get_active_validators),
        )
        // Network control routes
        .route("/network/block", post(network_handlers::block_connectivity))
        .route("/network/latency", post(network_handlers::add_latency))
        .route(
            "/network/packet-loss",
            post(network_handlers::add_packet_loss),
        )
        .route(
            "/network/policies",
            get(network_handlers::list_network_policies),
        )
        .route(
            "/network/policies",
            delete(network_handlers::clear_all_policies),
        )
        .route(
            "/network/policies/:name",
            delete(network_handlers::delete_network_policy),
        )
        .with_state(state);

    // Run our app with hyper
    let port = std::env::var("ORCHESTRATOR_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(3001);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));

    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(l) => l,
        Err(e) => {
            tracing::error!("Failed to bind to {}: {}", addr, e);
            return Err(e.into());
        }
    };

    tracing::info!("Listening on {}", addr);
    axum::serve(listener, app).await.unwrap();

    Ok(())
}
