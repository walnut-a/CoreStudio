#![no_std]
use core::panic::PanicInfo;

#[panic_handler]
fn panic(_: &PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

const CAP: usize = 8192;
static mut BUFFER: [u8; CAP * 2] = [0; CAP * 2];

#[unsafe(no_mangle)]
pub extern "C" fn scratch() -> *mut u8 {
    (&raw mut BUFFER).cast()
}

#[unsafe(no_mangle)]
pub extern "C" fn resolve(src: *mut u8, len: usize, dst: *mut u8, cap: usize) -> i32 {
    if src != scratch() || dst != src.wrapping_add(CAP) || cap != CAP || len > cap {
        return -1;
    }
    // The single-threaded Wasm guest makes no host calls and cannot reenter.
    let buffer = unsafe { &mut *(&raw mut BUFFER) };
    let (input, out) = buffer.split_at_mut(CAP);
    normalize(&input[..len], out) as i32
}

fn normalize(input: &[u8], out: &mut [u8]) -> usize {
    let mut used = 0;
    let mut start = 0;
    for i in 0..=input.len() {
        if i < input.len() && input[i] != b'/' {
            if matches!(input[i], 0..=31 | b':' | b'\\') {
                return 0;
            }
            continue;
        }
        if i == start {
            return 0;
        }
        if input[start] == b'.' {
            if i - start == 2 && input[start + 1] == b'.' {
                if used == 0 {
                    return 0;
                }
                while used > 0 && out[used - 1] != b'/' {
                    used -= 1;
                }
                used = used.saturating_sub(1);
            } else if i - start != 1 {
                return 0;
            }
        } else {
            if used > 0 {
                out[used] = b'/';
                used += 1;
            }
            for &ch in &input[start..i] {
                out[used] = ch;
                used += 1;
            }
        }
        start = i + 1;
    }
    used
}
