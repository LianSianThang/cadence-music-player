pub mod migrations;
pub mod models;
pub mod queries;

use parking_lot::Mutex;
use rusqlite::Connection;
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
    pub artwork_dir: PathBuf,
}

impl Database {
    pub fn open(db_path: &Path, artwork_dir: PathBuf) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("Failed to create db dir: {e}"))?;
        }
        std::fs::create_dir_all(&artwork_dir)
            .map_err(|e| format!("Failed to create artwork dir: {e}"))?;

        let mut conn =
            Connection::open(db_path).map_err(|e| format!("Failed to open sqlite db: {e}"))?;
        migrations::run_migrations(&mut conn)
            .map_err(|e| format!("Failed to run migrations: {e}"))?;

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            artwork_dir,
        })
    }

    pub fn open_in_memory(artwork_dir: PathBuf) -> Result<Self, String> {
        std::fs::create_dir_all(&artwork_dir)
            .map_err(|e| format!("Failed to create artwork dir: {e}"))?;
        let mut conn =
            Connection::open_in_memory().map_err(|e| format!("Failed to open memory db: {e}"))?;
        migrations::run_migrations(&mut conn)
            .map_err(|e| format!("Failed to run migrations: {e}"))?;

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            artwork_dir,
        })
    }

    pub fn with_conn<F, R>(&self, f: F) -> Result<R, String>
    where
        F: FnOnce(&Connection) -> rusqlite::Result<R>,
    {
        let guard = self.conn.lock();
        f(&guard).map_err(|e| e.to_string())
    }

    pub fn with_conn_mut<F, R>(&self, f: F) -> Result<R, String>
    where
        F: FnOnce(&mut Connection) -> rusqlite::Result<R>,
    {
        let mut guard = self.conn.lock();
        f(&mut guard).map_err(|e| e.to_string())
    }
}
