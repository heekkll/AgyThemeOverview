// macOS system-output tap. Only eight quantized frequency levels leave this process.
#import <Foundation/Foundation.h>
#import <CoreAudio/CoreAudio.h>
#import <CoreAudio/CATapDescription.h>
#import <CoreAudio/AudioHardwareTapping.h>
#import <Accelerate/Accelerate.h>
#import <stdatomic.h>
#import <signal.h>
#import <unistd.h>

enum { BandCount = 8, WindowSize = 1024 };
static const float edges[BandCount+1] = {35, 95, 200, 420, 850, 1700, 3400, 6800, 16000};
typedef struct {
    FFTSetup fft;
    float samples[WindowSize], window[WindowSize], real[WindowSize/2], imag[WindowSize/2], power[WindowSize/2];
    unsigned used;
    double rate;
    atomic_uint peaks[BandCount];
} Spectrum;

static void analyze(Spectrum *s) {
    DSPSplitComplex split = {s->real, s->imag};
    vDSP_vmul(s->samples, 1, s->window, 1, s->samples, 1, WindowSize);
    vDSP_ctoz((DSPComplex *)s->samples, 2, &split, 1, WindowSize/2);
    vDSP_fft_zrip(s->fft, &split, 1, 10, FFT_FORWARD);
    vDSP_zvmags(&split, 1, s->power, 1, WindowSize/2);
    for (int b = 0; b < BandCount; b++) {
        int first = MAX(1, (int)ceil(edges[b]*WindowSize/s->rate));
        int end = MIN(WindowSize/2, (int)ceil(edges[b+1]*WindowSize/s->rate));
        float peak = 0;
        for (int i = first; i < end; i++) peak = fmaxf(peak, s->power[i]);
        float db = 10 * log10f(fmaxf(peak / (WindowSize*WindowSize), 1e-10f));
        unsigned level = (unsigned)lrintf(100 * fminf(1, fmaxf(0, (db+64)/58)));
        unsigned old = atomic_load(&s->peaks[b]);
        while (old < level && !atomic_compare_exchange_weak(&s->peaks[b], &old, level)) {}
    }
}

static OSStatus sample(AudioObjectID device, const AudioTimeStamp *now, const AudioBufferList *input,
                       const AudioTimeStamp *inputTime, AudioBufferList *output, const AudioTimeStamp *outputTime, void *context) {
    if (!input || !input->mNumberBuffers) return noErr;
    const AudioBuffer *buf = &input->mBuffers[0];
    if (!buf->mData || !buf->mNumberChannels) return noErr;
    Spectrum *s = context;
    const float *values = buf->mData;
    for (unsigned i = 0; i < buf->mDataByteSize/sizeof(float); i += buf->mNumberChannels) {
        s->samples[s->used++] = values[i];
        if (s->used == WindowSize) { analyze(s); s->used = 0; }
    }
    return noErr;
}

static volatile sig_atomic_t running = 1;
static void stopMeter(int signalNumber) { running = 0; }

int main(void) {
    @autoreleasepool {
        signal(SIGPIPE, SIG_IGN);
        pid_t parent = getppid();
        CATapDescription *desc = [[CATapDescription alloc] initMonoGlobalTapButExcludeProcesses:@[]];
        desc.name = @"AGY Theme Pure Audio Visualizer";
        desc.privateTap = YES;
        desc.muteBehavior = CATapUnmuted;
        AudioObjectID tap = kAudioObjectUnknown, device = kAudioObjectUnknown;
        AudioDeviceIOProcID proc = NULL;
        Spectrum spectrum = {0};
        OSStatus err = AudioHardwareCreateProcessTap(desc, &tap);
        if (!err) {
            AudioObjectPropertyAddress property = {kAudioTapPropertyFormat, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain};
            AudioStreamBasicDescription format = {0};
            UInt32 bytes = sizeof(format);
            err = AudioObjectGetPropertyData(tap, &property, 0, NULL, &bytes, &format);
            if (!err && (format.mFormatID != kAudioFormatLinearPCM || !(format.mFormatFlags & kAudioFormatFlagIsFloat) ||
                         format.mBitsPerChannel != 32 || format.mSampleRate <= 0)) err = kAudioDeviceUnsupportedFormatError;
            spectrum.rate = format.mSampleRate;
        }
        if (!err) {
            NSDictionary *properties = @{
                @kAudioAggregateDeviceNameKey: desc.name,
                @kAudioAggregateDeviceUIDKey: NSUUID.UUID.UUIDString,
                @kAudioAggregateDeviceIsPrivateKey: @YES,
                @kAudioAggregateDeviceTapListKey: @[@{@kAudioSubTapUIDKey:desc.UUID.UUIDString}],
                @kAudioAggregateDeviceTapAutoStartKey: @YES
            };
            err = AudioHardwareCreateAggregateDevice((__bridge CFDictionaryRef)properties, &device);
        }
        if (!err) {
            spectrum.fft = vDSP_create_fftsetup(10, kFFTRadix2);
            vDSP_hann_window(spectrum.window, WindowSize, vDSP_HANN_NORM);
            err = spectrum.fft ? AudioDeviceCreateIOProcID(device, sample, &spectrum, &proc) : -1;
        }
        if (!err) err = AudioDeviceStart(device, proc);
        if (!err) {
            signal(SIGTERM, stopMeter);
            signal(SIGINT, stopMeter);
            unsigned last[BandCount];
            memset(last, 0xff, sizeof(last));
            while (running && getppid() == parent && parent != 1) {
                usleep(50000);
                unsigned bands[BandCount];
                for (int b = 0; b < BandCount; b++) bands[b] = atomic_exchange(&spectrum.peaks[b], 0);
                if (memcmp(bands, last, sizeof(last)) == 0) continue;
                for (int b = 0; b < BandCount; b++) printf("%s%u", b ? " " : "", bands[b]);
                putchar('\n');
                if (fflush(stdout) != 0) break;
                memcpy(last, bands, sizeof(last));
            }
            AudioDeviceStop(device, proc);
        }
        if (proc) AudioDeviceDestroyIOProcID(device, proc);
        if (device) AudioHardwareDestroyAggregateDevice(device);
        if (tap) AudioHardwareDestroyProcessTap(tap);
        if (spectrum.fft) vDSP_destroy_fftsetup(spectrum.fft);
        if (err) fprintf(stderr, "Core Audio status %d\n", (int)err);
        return err ? 1 : 0;
    }
}
