//! Schema inspection and column changes shared by the SQLite modules' migrations.

use rusqlite::{Connection, OptionalExtension, params};

pub(crate) fn table_exists(connection: &Connection, table: &str) -> rusqlite::Result<bool> {
    let exists: Option<i64> = connection
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1",
            params![table],
            |row| row.get(0),
        )
        .optional()?;
    Ok(exists.is_some())
}

pub(crate) fn column_exists(
    connection: &Connection,
    table: &str,
    column: &str,
) -> rusqlite::Result<bool> {
    let mut statement = connection.prepare(&format!("PRAGMA table_info({table})"))?;
    let columns = statement.query_map([], |row| row.get::<_, String>(1))?;
    for existing in columns {
        if existing? == column {
            return Ok(true);
        }
    }

    Ok(false)
}

/// Whether the column was missing and had to be added.
pub(crate) fn add_column_if_missing(
    connection: &Connection,
    table: &str,
    column: &str,
    definition: &str,
) -> rusqlite::Result<bool> {
    if column_exists(connection, table, column)? {
        return Ok(false);
    }

    connection.execute(
        &format!("ALTER TABLE {table} ADD COLUMN {column} {definition}"),
        [],
    )?;
    Ok(true)
}

/// Leaves the column in place when SQLite cannot drop it; no code reads a legacy column again.
pub(crate) fn drop_column_if_exists(
    connection: &Connection,
    table: &str,
    column: &str,
) -> rusqlite::Result<()> {
    if column_exists(connection, table, column)? {
        let _ = connection.execute(&format!("ALTER TABLE {table} DROP COLUMN {column}"), []);
    }
    Ok(())
}
