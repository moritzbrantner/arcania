//! Browser adapters. Public builds expose only Arcania.
mod arcania;

#[cfg(any(test, feature = "workshop"))]
mod workshop;
