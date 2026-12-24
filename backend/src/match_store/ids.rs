use std::time::{SystemTime, UNIX_EPOCH};

use crate::random_token::random_hex_token;

pub(super) fn readable_match_id(attempt: u32) -> String {
    timestamped_id("rl", attempt)
}

#[cfg(any(test, debug_assertions))]
pub(super) fn scenario_match_id(scenario_id: &str, attempt: u32) -> String {
    timestamped_id(&format!("dev-{scenario_id}"), attempt)
}

/// `prefix-<milliseconds>`, with `-<attempt>` for retries after a collision, both in base 36.
fn timestamped_id(prefix: &str, attempt: u32) -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(1);
    let suffix = if attempt == 0 {
        String::new()
    } else {
        format!("-{}", to_base36(u64::from(attempt)))
    };
    format!("{prefix}-{}{suffix}", to_base36(millis))
}

pub(super) fn random_seat_token() -> String {
    random_hex_token::<24>()
}

fn to_base36(mut value: u64) -> String {
    const DIGITS: &[u8; 36] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    if value == 0 {
        return "0".to_string();
    }

    let mut out = Vec::new();
    while value > 0 {
        out.push(DIGITS[(value % 36) as usize]);
        value /= 36;
    }
    out.reverse();
    String::from_utf8(out).expect("base36 should be valid ASCII")
}
