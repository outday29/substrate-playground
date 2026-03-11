use sqlx::{PgPool, postgres::PgPoolOptions};

#[derive(Clone)]
pub struct DatabaseService {
    pool: PgPool,
}

impl DatabaseService {
    pub async fn new(database_url: &str) -> Result<Self, sqlx::Error> {
        let pool = PgPoolOptions::new()
            .max_connections(5)
            .connect(database_url)
            .await?;

        Ok(Self { pool })
    }

    pub async fn init(&self) -> Result<(), sqlx::Error> {
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS node_keys (
                id SERIAL PRIMARY KEY,
                node_name VARCHAR(255) NOT NULL,
                identity VARCHAR(255) NOT NULL,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
            "#,
        )
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    pub async fn insert_key(&self, node_name: &str, identity: &str) -> Result<(), sqlx::Error> {
        sqlx::query(
            r#"
            INSERT INTO node_keys (node_name, identity)
            VALUES ($1, $2)
            "#,
        )
        .bind(node_name)
        .bind(identity)
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    pub async fn get_keys(&self, node_name: &str) -> Result<Vec<String>, sqlx::Error> {
        use sqlx::Row;
        let records = sqlx::query(
            r#"
            SELECT DISTINCT identity
            FROM node_keys
            WHERE node_name = $1
            ORDER BY identity ASC
            "#,
        )
        .bind(node_name)
        .fetch_all(&self.pool)
        .await?;

        let identities = records
            .into_iter()
            .map(|rec| rec.get::<String, _>("identity"))
            .collect();
        Ok(identities)
    }
}
