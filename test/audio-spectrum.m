// Exercise the same FFT and audio callback as the tap, using generated samples.
#define main agy_meter_main
#import "../audio-meter.m"
#undef main
#include <assert.h>

int main(void) {
    Spectrum s = { .rate = 48000 };
    s.fft = vDSP_create_fftsetup(10, kFFTRadix2);
    vDSP_hann_window(s.window, WindowSize, vDSP_HANN_NORM);
    float samples[WindowSize];
    AudioBufferList input = { .mNumberBuffers = 1, .mBuffers = {{1, sizeof(samples), samples}} };
    for (int b = 0; b <= BandCount; b++) {
        double hz = b == BandCount ? 0 : sqrt(edges[b] * edges[b+1]);
        for (int i = 0; i < WindowSize; i++) samples[i] = .3 * sin(i * 2 * M_PI * hz / s.rate);
        sample(0, NULL, &input, NULL, NULL, NULL, &s);
        unsigned max = 0;
        int strongest = -1;
        for (int i = 0; i < BandCount; i++) {
            unsigned level = atomic_exchange(&s.peaks[i], 0);
            if (level > max) { max = level; strongest = i; }
        }
        if (b == BandCount) assert(max == 0);
        else { assert(max > 40 && max <= 100); assert(strongest == b); }
    }
    vDSP_destroy_fftsetup(s.fft);
}
