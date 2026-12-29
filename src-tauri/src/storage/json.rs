//! Shared SQLite operations for typed records. Only internal table names are used.
use crate::domain::{CommandError, new_id, valid_id};
use rusqlite::{Connection, params};
use serde::{Serialize, de::DeserializeOwned};

pub(crate) fn db<T>(value: rusqlite::Result<T>) -> Result<T, CommandError> {
    value.map_err(|error| {
        crate::restore_diagnostics::sqlite(&error);
        CommandError::storage()
    })
}

pub(crate) fn encode<T: Serialize>(value: &T) -> Result<String, CommandError> {
    serde_json::to_string(value).map_err(|_| CommandError::storage())
}

pub(crate) fn generation(connection: &Connection, expected: &str) -> Result<(), CommandError> {
    valid_id(expected)?;
    let current: String = db(connection.query_row(
        "SELECT generation FROM workspace_state WHERE singleton=1",
        [],
        |row| row.get(0),
    ))?;
    if current != expected {
        return Err(CommandError::conflict());
    }
    Ok(())
}
pub(crate) fn changed(connection: &Connection) -> Result<(), CommandError> {
    db(connection.execute(
        "UPDATE workspace_state SET generation=?1 WHERE singleton=1",
        [new_id()],
    ))?;
    Ok(())
}

pub(crate) fn insert<T: Serialize>(
    connection: &Connection,
    table: &str,
    id: &str,
    value: &T,
) -> Result<(), CommandError> {
    crate::restore_diagnostics::table_operation("insert", table);
    db(connection.execute(
        &format!("INSERT INTO {table}(id,payload) VALUES(?1,?2)"),
        params![id, encode(value)?],
    ))?;
    Ok(())
}
pub(crate) fn update<T: Serialize>(
    connection: &Connection,
    table: &str,
    id: &str,
    value: &T,
) -> Result<(), CommandError> {
    crate::restore_diagnostics::table_operation("update", table);
    if db(connection.execute(
        &format!("UPDATE {table} SET payload=?2 WHERE id=?1"),
        params![id, encode(value)?],
    ))? != 1
    {
        return Err(CommandError::storage());
    }
    Ok(())
}
pub(crate) fn rows<T: DeserializeOwned>(
    connection: &Connection,
    table: &str,
) -> Result<Vec<T>, CommandError> {
    let mut query = db(connection.prepare(&format!("SELECT payload FROM {table} ORDER BY id")))?;
    let values = db(query.query_map([], |row| row.get::<_, String>(0)))?;
    values
        .map(|value| serde_json::from_str(&db(value)?).map_err(|_| CommandError::storage()))
        .collect()
}
