// Windows WASAPI loopback audio visualizer. Only eight quantized frequency levels leave this process.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

namespace AgyAudioMeter
{
    [ComImport]
    [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    internal class MMDeviceEnumeratorCom { }

    [ComImport]
    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceEnumerator
    {
        [PreserveSig]
        int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);
        [PreserveSig]
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
        [PreserveSig]
        int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string pwstrId, out IntPtr ppDevice);
        [PreserveSig]
        int RegisterEndpointNotificationCallback(IntPtr pClient);
        [PreserveSig]
        int UnregisterEndpointNotificationCallback(IntPtr pClient);
    }

    [ComImport]
    [Guid("D666063F-1587-4E43-81F1-B948E807363F")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDevice
    {
        [PreserveSig]
        int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
        [PreserveSig]
        int OpenPropertyStore(int stgmAccess, out IntPtr ppProperties);
        [PreserveSig]
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
        [PreserveSig]
        int GetState(out int pdwState);
    }

    [ComImport]
    [Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioClient
    {
        [PreserveSig]
        int Initialize(int ShareMode, int StreamFlags, long hnsBufferDuration, long hnsPeriodicity, IntPtr pFormat, IntPtr AudioSessionGuid);
        [PreserveSig]
        int GetBufferSize(out uint pNumBufferFrames);
        [PreserveSig]
        int GetStreamLatency(out long phnsLatency);
        [PreserveSig]
        int GetCurrentPadding(out uint pNumPaddingFrames);
        [PreserveSig]
        int IsFormatSupported(int ShareMode, IntPtr pFormat, out IntPtr ppClosestMatch);
        [PreserveSig]
        int GetMixFormat(out IntPtr ppDeviceFormat);
        [PreserveSig]
        int GetDevicePeriod(out long phnsDefaultDevicePeriod, out long phnsMinimumDevicePeriod);
        [PreserveSig]
        int Start();
        [PreserveSig]
        int Stop();
        [PreserveSig]
        int Reset();
        [PreserveSig]
        int SetEventHandle(IntPtr eventHandle);
        [PreserveSig]
        int GetService(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
    }

    [ComImport]
    [Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioCaptureClient
    {
        [PreserveSig]
        int GetBuffer(out IntPtr ppData, out uint pNumFramesToRead, out uint pdwFlags, out ulong pu64DevicePosition, out ulong pu64QPCPosition);
        [PreserveSig]
        int ReleaseBuffer(uint NumFramesRead);
        [PreserveSig]
        int GetNextPacketSize(out uint pNumFramesInNextPacket);
    }

    internal sealed class SpectrumAnalyzer
    {
        public const int BandCount = 8;
        public const int WindowSize = 1024;
        private static readonly double[] Edges = new double[] { 35, 95, 200, 420, 850, 1700, 3400, 6800, 16000 };
        private static readonly double[] HannWindow = BuildHannWindow();

        private static double[] BuildHannWindow()
        {
            double[] w = new double[WindowSize];
            double norm = Math.Sqrt(2.0 / 3.0);
            for (int i = 0; i < WindowSize; i++)
            {
                w[i] = norm * (1.0 - Math.Cos(2.0 * Math.PI * i / WindowSize));
            }
            return w;
        }

        private readonly double[] _samples = new double[WindowSize];
        private readonly double[] _real = new double[WindowSize];
        private readonly double[] _imag = new double[WindowSize];
        private readonly double[] _power = new double[WindowSize / 2];
        private readonly int[] _peaks = new int[BandCount];
        private int _used;
        private double _sampleRate;

        public SpectrumAnalyzer(double sampleRate)
        {
            _sampleRate = sampleRate > 0 ? sampleRate : 48000.0;
        }

        public void PushSample(double sample)
        {
            _samples[_used++] = sample;
            if (_used == WindowSize)
            {
                Analyze();
                _used = 0;
            }
        }

        private void Analyze()
        {
            for (int i = 0; i < WindowSize; i++)
            {
                _real[i] = _samples[i] * HannWindow[i];
                _imag[i] = 0.0;
            }

            // In-place bit-reversal permutation for 1024-point Radix-2 FFT.
            int j = 0;
            for (int i = 1; i < WindowSize; i++)
            {
                int bit = WindowSize >> 1;
                while ((j & bit) != 0)
                {
                    j ^= bit;
                    bit >>= 1;
                }
                j ^= bit;
                if (i < j)
                {
                    double tmpR = _real[i];
                    _real[i] = _real[j];
                    _real[j] = tmpR;
                }
            }

            for (int len = 2; len <= WindowSize; len <<= 1)
            {
                double angle = -2.0 * Math.PI / len;
                double wLenR = Math.Cos(angle);
                double wLenI = Math.Sin(angle);
                int half = len >> 1;
                for (int i = 0; i < WindowSize; i += len)
                {
                    double wR = 1.0;
                    double wI = 0.0;
                    for (int k = 0; k < half; k++)
                    {
                        int uIdx = i + k;
                        int vIdx = uIdx + half;
                        double vR = _real[vIdx] * wR - _imag[vIdx] * wI;
                        double vI = _real[vIdx] * wI + _imag[vIdx] * wR;
                        _real[vIdx] = _real[uIdx] - vR;
                        _imag[vIdx] = _imag[uIdx] - vI;
                        _real[uIdx] += vR;
                        _imag[uIdx] += vI;
                        double nextWR = wR * wLenR - wI * wLenI;
                        wI = wR * wLenI + wI * wLenR;
                        wR = nextWR;
                    }
                }
            }

            int bins = WindowSize / 2;
            for (int i = 0; i < bins; i++)
            {
                // Match vDSP_fft_zrip scaling (2x real DFT magnitude -> 4x power).
                double r = _real[i];
                double im = _imag[i];
                _power[i] = 4.0 * (r * r + im * im);
            }

            for (int b = 0; b < BandCount; b++)
            {
                int first = Math.Max(1, (int)Math.Ceiling(Edges[b] * WindowSize / _sampleRate));
                int end = Math.Min(bins, (int)Math.Ceiling(Edges[b + 1] * WindowSize / _sampleRate));
                double peak = 0.0;
                for (int i = first; i < end; i++)
                {
                    if (_power[i] > peak) peak = _power[i];
                }
                double db = 10.0 * Math.Log10(Math.Max(peak / (WindowSize * WindowSize), 1e-10));
                double norm = Math.Min(1.0, Math.Max(0.0, (db + 64.0) / 58.0));
                int level = (int)Math.Round(100.0 * norm);
                if (level > _peaks[b]) _peaks[b] = level;
            }
        }

        public int[] TakePeaks()
        {
            int[] result = new int[BandCount];
            for (int b = 0; b < BandCount; b++)
            {
                result[b] = _peaks[b];
                _peaks[b] = 0;
            }
            return result;
        }
    }

    internal static class Program
    {
        private static readonly Guid IidIAudioClient = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
        private static readonly Guid IidIAudioCaptureClient = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
        private static readonly Guid SubtypeIeeeFloat = new Guid("00000003-0000-0010-8000-00aa00389b71");
        private static readonly Guid SubtypePcm = new Guid("00000001-0000-0010-8000-00aa00389b71");

        private const int ERender = 0;
        private const int EConsole = 0;
        private const int ClsCtxAll = 23;
        private const int AudClntShareModeShared = 0;
        private const int AudClntStreamFlagsLoopback = 0x00020000;
        private const uint AudClntBufferFlagsSilent = 0x2;
        private const int AudClntEDeviceInvalidated = unchecked((int)0x88890004);

        private static volatile bool _running = true;

        private static int RunSpectrumTest()
        {
            double rate = 48000.0;
            double[] centers = new double[] { 60, 140, 290, 600, 1200, 2400, 4800, 10000 };
            for (int target = 0; target < SpectrumAnalyzer.BandCount; target++)
            {
                SpectrumAnalyzer analyzer = new SpectrumAnalyzer(rate);
                double freq = centers[target];
                for (int i = 0; i < SpectrumAnalyzer.WindowSize * 2; i++)
                {
                    analyzer.PushSample(0.5 * Math.Sin(2.0 * Math.PI * freq * i / rate));
                }
                int[] peaks = analyzer.TakePeaks();
                if (peaks[target] < 70)
                {
                    Console.Error.WriteLine("Band {0} peak too low: {1}", target, peaks[target]);
                    return 1;
                }
                for (int other = 0; other < SpectrumAnalyzer.BandCount; other++)
                {
                    if (other != target && peaks[other] >= peaks[target])
                    {
                        Console.Error.WriteLine("Band {0} bled into band {1}: {2} vs {3}", target, other, peaks[target], peaks[other]);
                        return 1;
                    }
                }
            }

            SpectrumAnalyzer silence = new SpectrumAnalyzer(rate);
            for (int i = 0; i < SpectrumAnalyzer.WindowSize * 2; i++) silence.PushSample(0.0);
            int[] zero = silence.TakePeaks();
            for (int b = 0; b < SpectrumAnalyzer.BandCount; b++)
            {
                if (zero[b] != 0)
                {
                    Console.Error.WriteLine("Silence band {0} non-zero: {1}", b, zero[b]);
                    return 1;
                }
            }
            return 0;
        }

        private static bool IsParentAlive(Process parent)
        {
            if (parent == null) return true;
            try
            {
                return !parent.HasExited;
            }
            catch
            {
                return false;
            }
        }

        private static bool ParseFormat(IntPtr formatPtr, out int channels, out double sampleRate, out int bitsPerSample, out bool isFloat)
        {
            ushort tag = (ushort)Marshal.ReadInt16(formatPtr, 0);
            channels = (ushort)Marshal.ReadInt16(formatPtr, 2);
            sampleRate = (uint)Marshal.ReadInt32(formatPtr, 4);
            bitsPerSample = (ushort)Marshal.ReadInt16(formatPtr, 14);
            isFloat = false;
            if (channels <= 0 || sampleRate <= 0) return false;
            if (tag == 3 && bitsPerSample == 32)
            {
                isFloat = true;
                return true;
            }
            if (tag == 1 && (bitsPerSample == 16 || bitsPerSample == 32))
            {
                return true;
            }
            if (tag == 0xFFFE)
            {
                byte[] guidBytes = new byte[16];
                Marshal.Copy(IntPtr.Add(formatPtr, 24), guidBytes, 0, 16);
                Guid subFormat = new Guid(guidBytes);
                if (subFormat == SubtypeIeeeFloat && bitsPerSample == 32)
                {
                    isFloat = true;
                    return true;
                }
                if (subFormat == SubtypePcm && (bitsPerSample == 16 || bitsPerSample == 32))
                {
                    return true;
                }
            }
            return false;
        }

        private static unsafe void FeedPacket(SpectrumAnalyzer analyzer, IntPtr dataPtr, uint frames, uint flags, int channels, int bitsPerSample, bool isFloat)
        {
            if ((flags & AudClntBufferFlagsSilent) != 0 || dataPtr == IntPtr.Zero)
            {
                for (uint i = 0; i < frames; i++) analyzer.PushSample(0.0);
                return;
            }
            if (isFloat && bitsPerSample == 32)
            {
                float* ptr = (float*)dataPtr.ToPointer();
                for (uint i = 0; i < frames; i++)
                {
                    double sum = 0.0;
                    for (int c = 0; c < channels; c++) sum += ptr[i * channels + c];
                    analyzer.PushSample(sum / channels);
                }
            }
            else if (!isFloat && bitsPerSample == 16)
            {
                short* ptr = (short*)dataPtr.ToPointer();
                for (uint i = 0; i < frames; i++)
                {
                    double sum = 0.0;
                    for (int c = 0; c < channels; c++) sum += ptr[i * channels + c] / 32768.0;
                    analyzer.PushSample(sum / channels);
                }
            }
            else if (!isFloat && bitsPerSample == 32)
            {
                int* ptr = (int*)dataPtr.ToPointer();
                for (uint i = 0; i < frames; i++)
                {
                    double sum = 0.0;
                    for (int c = 0; c < channels; c++) sum += ptr[i * channels + c] / 2147483648.0;
                    analyzer.PushSample(sum / channels);
                }
            }
        }

        [MTAThread]
        public static int Main(string[] args)
        {
            int parentPid = 0;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--test-spectrum")
                {
                    return RunSpectrumTest();
                }
                if (args[i] == "--parent-pid" && i + 1 < args.Length)
                {
                    int.TryParse(args[++i], out parentPid);
                }
            }

            Process parent = null;
            if (parentPid > 0)
            {
                try { parent = Process.GetProcessById(parentPid); }
                catch { return 0; }
            }

            Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e)
            {
                e.Cancel = true;
                _running = false;
            };

            int[] last = new int[SpectrumAnalyzer.BandCount];
            for (int b = 0; b < SpectrumAnalyzer.BandCount; b++) last[b] = -1;

            IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorCom();
            try
            {
                while (_running && IsParentAlive(parent))
                {
                    IMMDevice device = null;
                    IAudioClient audioClient = null;
                    IAudioCaptureClient captureClient = null;
                    IntPtr formatPtr = IntPtr.Zero;
                    bool started = false;
                    try
                    {
                        int hr = enumerator.GetDefaultAudioEndpoint(ERender, EConsole, out device);
                        if (hr != 0 || device == null)
                        {
                            Thread.Sleep(500);
                            continue;
                        }

                        Guid iidClient = IidIAudioClient;
                        object clientObj;
                        hr = device.Activate(ref iidClient, ClsCtxAll, IntPtr.Zero, out clientObj);
                        if (hr != 0 || clientObj == null) return 1;
                        audioClient = (IAudioClient)clientObj;

                        hr = audioClient.GetMixFormat(out formatPtr);
                        if (hr != 0 || formatPtr == IntPtr.Zero) return 1;

                        int channels, bitsPerSample;
                        double sampleRate;
                        bool isFloat;
                        if (!ParseFormat(formatPtr, out channels, out sampleRate, out bitsPerSample, out isFloat))
                        {
                            return 1;
                        }

                        hr = audioClient.Initialize(AudClntShareModeShared, AudClntStreamFlagsLoopback, 1000000, 0, formatPtr, IntPtr.Zero);
                        Marshal.FreeCoTaskMem(formatPtr);
                        formatPtr = IntPtr.Zero;
                        if (hr != 0)
                        {
                            if (hr == AudClntEDeviceInvalidated) { Thread.Sleep(250); continue; }
                            return 1;
                        }

                        Guid iidCapture = IidIAudioCaptureClient;
                        object captureObj;
                        hr = audioClient.GetService(ref iidCapture, out captureObj);
                        if (hr != 0 || captureObj == null) return 1;
                        captureClient = (IAudioCaptureClient)captureObj;

                        hr = audioClient.Start();
                        if (hr != 0) return 1;
                        started = true;

                        SpectrumAnalyzer analyzer = new SpectrumAnalyzer(sampleRate);
                        Stopwatch emitClock = Stopwatch.StartNew();

                        while (_running && IsParentAlive(parent))
                        {
                            uint packetLength;
                            hr = captureClient.GetNextPacketSize(out packetLength);
                            if (hr == AudClntEDeviceInvalidated) break;
                            if (hr != 0) return 1;

                            while (packetLength > 0 && _running)
                            {
                                IntPtr dataPtr;
                                uint frames;
                                uint flags;
                                ulong devPos, qpcPos;
                                hr = captureClient.GetBuffer(out dataPtr, out frames, out flags, out devPos, out qpcPos);
                                if (hr == AudClntEDeviceInvalidated) break;
                                if (hr != 0) return 1;

                                try
                                {
                                    if (frames > 0)
                                    {
                                        FeedPacket(analyzer, dataPtr, frames, flags, channels, bitsPerSample, isFloat);
                                    }
                                }
                                finally
                                {
                                    captureClient.ReleaseBuffer(frames);
                                }

                                hr = captureClient.GetNextPacketSize(out packetLength);
                                if (hr == AudClntEDeviceInvalidated) break;
                                if (hr != 0) return 1;
                            }

                            if (hr == AudClntEDeviceInvalidated) break;

                            if (emitClock.ElapsedMilliseconds >= 50)
                            {
                                emitClock.Restart();
                                int[] bands = analyzer.TakePeaks();
                                bool changed = false;
                                for (int b = 0; b < SpectrumAnalyzer.BandCount; b++)
                                {
                                    if (bands[b] != last[b]) { changed = true; break; }
                                }
                                if (changed)
                                {
                                    Console.WriteLine(string.Join(" ", bands));
                                    Console.Out.Flush();
                                    Array.Copy(bands, last, SpectrumAnalyzer.BandCount);
                                }
                            }

                            Thread.Sleep(15);
                        }
                    }
                    finally
                    {
                        if (formatPtr != IntPtr.Zero) Marshal.FreeCoTaskMem(formatPtr);
                        if (started && audioClient != null) audioClient.Stop();
                        if (captureClient != null) Marshal.ReleaseComObject(captureClient);
                        if (audioClient != null) Marshal.ReleaseComObject(audioClient);
                        if (device != null) Marshal.ReleaseComObject(device);
                    }
                }
            }
            finally
            {
                if (enumerator != null) Marshal.ReleaseComObject(enumerator);
            }
            return 0;
        }
    }
}
