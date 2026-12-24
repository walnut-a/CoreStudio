// The exact same kernel runs natively and in the Lab's WebAssembly instance.
pub const MAX_BOXES: usize = 10_000;
pub fn visibility(boxes: &[[f64; 4]], view: [f64; 5], out: &mut [u8]) {
    let [sx, sy, z, width, height] = view;
    for (b, visible) in boxes.iter().zip(out.iter_mut()) {
        let x = (b[0] + sx) * z;
        let y = (b[1] + sy) * z;
        *visible = u8::from(x < width && y < height && x + b[2] * z > 0.0 && y + b[3] * z > 0.0);
    }
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::*;
    use std::cell::RefCell;
    // One instance per canvas. Fixed storage never reallocates between calls.
    thread_local! {
        static BOXES:RefCell<[[f64;4];MAX_BOXES]>=const{RefCell::new([[0.0;4];MAX_BOXES])};
        static FLAGS:RefCell<[u8;MAX_BOXES]>=const{RefCell::new([0;MAX_BOXES])};
    }
    #[no_mangle]
    pub extern "C" fn capacity() -> usize {
        MAX_BOXES
    }
    #[no_mangle]
    pub extern "C" fn input() -> usize {
        BOXES.with(|b| b.as_ptr() as usize)
    }
    #[no_mangle]
    pub extern "C" fn output() -> usize {
        FLAGS.with(|f| f.as_ptr() as usize)
    }
    #[no_mangle]
    pub extern "C" fn scan(n: usize, sx: f64, sy: f64, z: f64, w: f64, h: f64) {
        BOXES.with_borrow(|boxes| {
            FLAGS.with_borrow_mut(|out| visibility(&boxes[..n], [sx, sy, z, w, h], &mut out[..n]))
        })
    }
}
