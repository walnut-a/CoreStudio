mod scheduler;

use std::hint::black_box;
use std::io::{self, Read, Write};
use std::time::Instant;

// Read one scene, then replay its camera path locally and over stdio.
// Each reply is a visibility byte per box, in the original scene order.
fn read_row<const N: usize>(input: &mut impl Read) -> io::Result<[f64; N]> {
    let mut row = [0.0; N];
    for value in &mut row {
        let mut bytes = [0; 8];
        input.read_exact(&mut bytes)?;
        *value = f64::from_le_bytes(bytes);
    }
    Ok(row)
}
fn main() -> io::Result<()> {
    let mut args = std::env::args().skip(1);
    let count: usize = args.next().unwrap().parse().unwrap();
    let steps: usize = args.next().unwrap().parse().unwrap();
    assert!((1..=scheduler::MAX_BOXES).contains(&count) && steps > 0);
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let boxes = (0..count)
        .map(|_| read_row(&mut input))
        .collect::<io::Result<Vec<_>>>()?;
    let views = (0..steps)
        .map(|_| read_row(&mut input))
        .collect::<io::Result<Vec<_>>>()?;
    let mut flags = vec![0; count];
    let repeats = 2_000_000usize.div_ceil(steps * count);
    let mut samples = Vec::new();
    for i in 0..26 {
        let begin = Instant::now();
        for _ in 0..repeats {
            for view in &views {
                scheduler::visibility(black_box(&boxes), black_box(*view), &mut flags);
                black_box(&flags);
            }
        }
        if i >= 5 {
            samples.push(begin.elapsed().as_secs_f64() * 1e6 / (repeats * steps) as f64);
        }
    }
    samples.sort_by(f64::total_cmp);
    output.write_all(&samples[samples.len() / 2].to_le_bytes())?;
    output.flush()?;
    for _ in 0..steps {
        scheduler::visibility(&boxes, read_row(&mut input)?, &mut flags);
        output.write_all(&flags)?;
        output.flush()?;
    }
    Ok(())
}
