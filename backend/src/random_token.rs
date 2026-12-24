use rand::Rng;
use rand::rand_core::UnwrapErr;
use rand::rngs::SysRng;

/// `BYTES` bytes of operating system randomness as lowercase hex, for secrets and capability URLs.
pub(crate) fn random_hex_token<const BYTES: usize>() -> String {
    let mut bytes = [0_u8; BYTES];
    UnwrapErr(SysRng).fill_bytes(&mut bytes);
    let mut token = String::with_capacity(BYTES * 2);
    for byte in bytes {
        token.push_str(&format!("{byte:02x}"));
    }
    token
}
