use rune_lanes_core::arcania::Session;
use wasm_bindgen::prelude::*;
#[wasm_bindgen]
pub struct Arcania(Session);
#[wasm_bindgen]
impl Arcania {
    pub fn validate(counts: Vec<usize>) -> Option<String> {
        Session::validate(&counts).err().map(str::to_owned)
    }
    pub fn catalog(version: Option<u32>) -> String {
        version
            .map_or_else(Session::catalog, Session::catalog_for)
            .to_string()
    }
    #[wasm_bindgen(constructor)]
    pub fn new(data: &str) -> Result<Self, JsValue> {
        Ok(Self(Session::restore(data)?))
    }
    pub fn view(&self) -> String {
        self.0.view().to_string()
    }
    pub fn duel_view(&self, seat: usize) -> Result<String, JsValue> {
        Ok(self.0.duel_view(seat)?.to_string())
    }
    pub fn save(&self) -> String {
        self.0.save()
    }
    pub fn submit(&mut self, index: usize) -> Result<(), JsValue> {
        Ok(self.0.submit(index)?)
    }
}
