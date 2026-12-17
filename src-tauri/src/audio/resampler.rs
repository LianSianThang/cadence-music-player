/// Streaming stereo cubic-Hermite resampler for matching decoded track sample rate to WASAPI device rate.
pub struct StereoResampler {
    in_rate: u32,
    out_rate: u32,
    step: f64,
    phase: f64,
    history: [[f32; 2]; 4],
    initialized: bool,
}

impl StereoResampler {
    pub fn new(in_rate: u32, out_rate: u32) -> Self {
        let in_r = in_rate.max(1);
        let out_r = out_rate.max(1);
        Self {
            in_rate: in_r,
            out_rate: out_r,
            step: in_r as f64 / out_r as f64,
            phase: 0.0,
            history: [[0.0; 2]; 4],
            initialized: false,
        }
    }

    pub fn reset(&mut self) {
        self.phase = 0.0;
        self.history = [[0.0; 2]; 4];
        self.initialized = false;
    }

    pub fn needs_resampling(&self) -> bool {
        self.in_rate != self.out_rate
    }

    pub fn process(&mut self, input_stereo: &[f32], output_stereo: &mut Vec<f32>) {
        output_stereo.clear();
        if input_stereo.is_empty() {
            return;
        }

        if !self.needs_resampling() {
            output_stereo.extend_from_slice(input_stereo);
            return;
        }

        for frame in input_stereo.chunks_exact(2) {
            let s = [frame[0], frame[1]];
            if !self.initialized {
                self.history = [s, s, s, s];
                self.initialized = true;
            } else {
                self.history[0] = self.history[1];
                self.history[1] = self.history[2];
                self.history[2] = self.history[3];
                self.history[3] = s;
            }

            while self.phase < 1.0 {
                let t = self.phase as f32;
                let l = hermite(
                    self.history[0][0],
                    self.history[1][0],
                    self.history[2][0],
                    self.history[3][0],
                    t,
                );
                let r = hermite(
                    self.history[0][1],
                    self.history[1][1],
                    self.history[2][1],
                    self.history[3][1],
                    t,
                );
                output_stereo.push(l);
                output_stereo.push(r);
                self.phase += self.step;
            }
            self.phase -= 1.0;
        }
    }
}

#[inline(always)]
fn hermite(y0: f32, y1: f32, y2: f32, y3: f32, t: f32) -> f32 {
    let c0 = y1;
    let c1 = 0.5 * (y2 - y0);
    let c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
    let c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
    ((c3 * t + c2) * t + c1) * t + c0
}
