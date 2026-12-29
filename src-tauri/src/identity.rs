//! The optional steward is a single cosmetic record. Discoveries are read
//! from the existing history and never need an award or a second ledger.
use crate::domain::{CommandError, new_id, next_revision, now};
use crate::storage::json::{db, insert, rows, update};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

// Serde also accepts positional arrays for structs. At the command and
// import boundaries, [null] must never count as an explicit empty identity.
pub(crate) struct Object<T>(pub T);

impl<'de, T: Deserialize<'de>> Deserialize<'de> for Object<T> {
    fn deserialize<D: serde::Deserializer<'de>>(source: D) -> Result<Self, D::Error> {
        use serde::de::{MapAccess, Visitor, value::MapAccessDeserializer};
        use std::marker::PhantomData;
        struct ObjectVisitor<T>(PhantomData<T>);
        impl<'de, T: Deserialize<'de>> Visitor<'de> for ObjectVisitor<T> {
            type Value = Object<T>;

            fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str("an object with named fields")
            }
            fn visit_map<M: MapAccess<'de>>(self, map: M) -> Result<Self::Value, M::Error> {
                T::deserialize(MapAccessDeserializer::new(map)).map(Object)
            }
        }
        source.deserialize_map(ObjectVisitor(PhantomData))
    }
}

pub(crate) fn present_identity<'de, D: serde::Deserializer<'de>>(
    source: D,
) -> Result<Option<IdentityState>, D::Error> {
    Object::deserialize(source).map(|object| Some(object.0))
}

fn required_steward<'de, D: serde::Deserializer<'de>>(
    source: D,
) -> Result<Option<Steward>, D::Error> {
    Option::<Object<Steward>>::deserialize(source).map(|value| value.map(|object| object.0))
}

// A JSON unit enum can also deserialize from {"variant":null}. Only
// literal string keys are part of the portable appearance contract.
fn choice<'de, D, T>(source: D) -> Result<T, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    use serde::de::IntoDeserializer;
    T::deserialize(String::deserialize(source)?.into_deserializer())
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct IdentityState {
    #[serde(deserialize_with = "required_steward")]
    pub steward: Option<Steward>,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Emblem {
    Heron,
    Fox,
    Owl,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Crest {
    Beacon,
    Bridge,
    Star,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Palette {
    Tide,
    Clay,
    Pine,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Steward {
    pub id: String,
    pub revision: u32,
    pub created_at: String,
    pub updated_at: String,
    pub name: String,
    pub title: String,
    #[serde(deserialize_with = "choice")]
    pub emblem: Emblem,
    #[serde(deserialize_with = "choice")]
    pub crest: Crest,
    #[serde(deserialize_with = "choice")]
    pub palette: Palette,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SaveStewardInput {
    pub expected_generation: String,
    pub name: String,
    pub title: String,
    #[serde(deserialize_with = "choice")]
    pub emblem: Emblem,
    #[serde(deserialize_with = "choice")]
    pub crest: Crest,
    #[serde(deserialize_with = "choice")]
    pub palette: Palette,
}

fn validate_labels(name: &str, title: &str) -> Result<(), CommandError> {
    for value in [name, title] {
        if value.chars().count() > 48
            || value
                .chars()
                .any(|c| c.is_control() || matches!(c, '\u{2028}' | '\u{2029}'))
        {
            return Err(CommandError::invalid(
                "The steward name and title can each contain up to 48 characters on one line without control characters.",
            ));
        }
    }
    Ok(())
}

impl Steward {
    pub(crate) fn validate(&self) -> Result<(), CommandError> {
        validate_labels(&self.name, &self.title)
    }
}

impl IdentityState {
    pub(crate) fn save(&mut self, input: &SaveStewardInput) -> Result<bool, CommandError> {
        validate_labels(&input.name, &input.title)?;
        let at = now();
        let (id, revision, created_at) = if let Some(current) = &self.steward {
            if current.name == input.name
                && current.title == input.title
                && current.emblem == input.emblem
                && current.crest == input.crest
                && current.palette == input.palette
            {
                return Ok(false);
            }
            (
                current.id.clone(),
                next_revision(current.revision)?,
                current.created_at.clone(),
            )
        } else {
            (new_id(), 1, at.clone())
        };
        self.steward = Some(Steward {
            id,
            revision,
            created_at,
            updated_at: at,
            name: input.name.clone(),
            title: input.title.clone(),
            emblem: input.emblem,
            crest: input.crest,
            palette: input.palette,
        });
        Ok(true)
    }
}

pub(crate) fn read(c: &Connection) -> Result<IdentityState, CommandError> {
    let mut records = rows(c, "stewards")?;
    if records.len() > 1 {
        return Err(CommandError::storage());
    }
    Ok(IdentityState {
        steward: records.pop(),
    })
}

pub(crate) fn clear(c: &Connection) -> Result<(), CommandError> {
    db(c.execute_batch("DELETE FROM stewards;"))
}

pub(crate) fn sync(
    c: &Connection,
    before: &IdentityState,
    after: &IdentityState,
) -> Result<(), CommandError> {
    match (&before.steward, &after.steward) {
        (None, None) => Ok(()),
        (None, Some(row)) => insert(c, "stewards", &row.id, row),
        (Some(old), Some(row)) if old.id == row.id => update(c, "stewards", &row.id, row),
        _ => Err(CommandError::invalid(
            "Editing cannot replace a steward's identity.",
        )),
    }
}
