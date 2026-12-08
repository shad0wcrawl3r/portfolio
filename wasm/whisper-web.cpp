// Browser binding for whisper.cpp, used by /whisper.
//
// Loaded inside a Web Worker (public/whisper/worker.js), so the calls below
// may block for as long as they need to without freezing the page. Built
// twice by scripts/build-wasm.sh:
//   whisper-gpu: ggml WebGPU backend + JSPI. load()/transcribe() are async
//                exports so the GPU backend can await device work.
//   whisper-cpu: ggml CPU backend only, for browsers without WebGPU/JSPI.

#include "ggml-backend.h"
#include "whisper.h"

#include <emscripten.h>
#include <emscripten/bind.h>

#include <algorithm>
#include <cstdio>
#include <string>
#include <thread>
#include <vector>

static whisper_context * g_ctx = nullptr;
static std::vector<float> g_audio;
static std::string        g_devices;
static bool               g_gpu = false;
static double             g_t0  = 0;

EM_JS(void, js_progress, (int p), {
    if (Module.onProgress) Module.onProgress(p);
});

EM_JS(void, js_segment, (double t0, double t1, const char * text), {
    if (Module.onSegment) Module.onSegment(t0, t1, UTF8ToString(text));
});

static void json_escape(std::string & out, const char * s) {
    for (; *s; ++s) {
        const unsigned char c = *s;
        switch (c) {
            case '"':  out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\n': out += "\\n";  break;
            case '\r': out += "\\r";  break;
            case '\t': out += "\\t";  break;
            default:
                if (c < 0x20) {
                    char buf[8];
                    snprintf(buf, sizeof(buf), "\\u%04x", c);
                    out += buf;
                } else {
                    out += (char) c;
                }
        }
    }
}

// Which ggml devices exist, e.g. [{"name":"WebGPU","type":"gpu"},{"name":"CPU","type":"cpu"}]
static std::string list_devices() {
    std::string out = "[";
    for (size_t i = 0; i < ggml_backend_dev_count(); ++i) {
        ggml_backend_dev_t dev = ggml_backend_dev_get(i);
        const char * type = "cpu";
        switch (ggml_backend_dev_type(dev)) {
            case GGML_BACKEND_DEVICE_TYPE_GPU:   type = "gpu";   break;
            case GGML_BACKEND_DEVICE_TYPE_IGPU:  type = "igpu";  break;
            case GGML_BACKEND_DEVICE_TYPE_ACCEL: type = "accel"; break;
            default: break;
        }
        if (i) out += ",";
        out += "{\"name\":\"";
        json_escape(out, ggml_backend_dev_name(dev));
        out += "\",\"description\":\"";
        json_escape(out, ggml_backend_dev_description(dev));
        out += "\",\"type\":\"";
        out += type;
        out += "\"}";
    }
    return out + "]";
}

static bool load(const std::string & path, bool use_gpu) {
    if (g_ctx) {
        whisper_free(g_ctx);
        g_ctx = nullptr;
    }
    whisper_context_params cparams = whisper_context_default_params();
    cparams.use_gpu    = use_gpu;
    cparams.flash_attn = use_gpu;
    g_ctx = whisper_init_from_file_with_params(path.c_str(), cparams);
    g_gpu = use_gpu;
    g_devices = list_devices();
    return g_ctx != nullptr;
}

static std::string devices() {
    return g_devices.empty() ? list_devices() : g_devices;
}

// Copy a Float32Array (16 kHz mono PCM) into wasm memory for the next transcribe().
static void set_audio(const emscripten::val & audio) {
    const int n = audio["length"].as<int>();
    g_audio.resize(n);
    emscripten::val heap   = emscripten::val::module_property("HEAPU8");
    emscripten::val memory = heap["buffer"];
    emscripten::val view   = audio["constructor"].new_(memory, reinterpret_cast<uintptr_t>(g_audio.data()), n);
    view.call<void>("set", audio);
}

// Transcribe (or translate to English) the audio from set_audio().
// live: short-window settings for the preview while recording.
// Returns {"lang":"ne","segments":[{"t0":0,"t1":2.4,"text":"..."}]}; times in seconds.
static std::string transcribe(const std::string & lang, bool translate, bool live) {
    if (!g_ctx) return "{\"error\":\"no model loaded\"}";

    whisper_full_params p = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    // On GPU the CPU only does the mel spectrogram and glue: fewer threads, less contention.
    p.n_threads        = std::max(1, std::min(g_gpu ? 4 : 8, (int) std::thread::hardware_concurrency()));
    p.translate        = translate;
    p.language         = lang.c_str();
    p.detect_language  = false;
    p.no_context       = true;  // whisper-cli -mc 0: stops loops on long audio
    p.suppress_nst     = true;  // whisper-cli -sns
    p.print_realtime   = false;
    p.print_progress   = false;
    p.print_timestamps = false;
    p.print_special    = false;

    if (live) {
        p.single_segment  = true;
        p.max_tokens      = 64;
        p.audio_ctx       = 768;  // partial encoder context: much faster on short windows
        p.temperature_inc = -1.0f;
    } else {
        g_t0 = emscripten_get_now();
        fprintf(stderr, "whisper-web: transcribe %.1f s of audio, lang=%s translate=%d threads=%d %s\n",
                g_audio.size() / 16000.0, lang.c_str(), (int) translate, p.n_threads, g_gpu ? "gpu" : "cpu");
        p.encoder_begin_callback = [](whisper_context *, whisper_state *, void *) {
            fprintf(stderr, "whisper-web: encoder start (+%.0f ms)\n", emscripten_get_now() - g_t0);
            return true;
        };
        p.progress_callback = [](whisper_context *, whisper_state *, int progress, void *) { js_progress(progress); };
        p.new_segment_callback = [](whisper_context * ctx, whisper_state *, int n_new, void *) {
            const int n = whisper_full_n_segments(ctx);
            for (int i = n - n_new; i < n; ++i) {
                js_segment(whisper_full_get_segment_t0(ctx, i) / 100.0,
                           whisper_full_get_segment_t1(ctx, i) / 100.0,
                           whisper_full_get_segment_text(ctx, i));
            }
        };
    }

    if (whisper_full(g_ctx, p, g_audio.data(), (int) g_audio.size()) != 0) {
        return "{\"error\":\"whisper_full failed\"}";
    }
    if (!live) fprintf(stderr, "whisper-web: done in %.0f ms\n", emscripten_get_now() - g_t0);

    std::string out = "{\"lang\":\"";
    out += whisper_lang_str(whisper_full_lang_id(g_ctx));
    out += "\",\"segments\":[";
    const int n = whisper_full_n_segments(g_ctx);
    for (int i = 0; i < n; ++i) {
        char ts[64];
        snprintf(ts, sizeof(ts), "{\"t0\":%.2f,\"t1\":%.2f,\"text\":\"",
                 whisper_full_get_segment_t0(g_ctx, i) / 100.0, whisper_full_get_segment_t1(g_ctx, i) / 100.0);
        if (i) out += ",";
        out += ts;
        json_escape(out, whisper_full_get_segment_text(g_ctx, i));
        out += "\"}";
    }
    return out + "]}";
}

EMSCRIPTEN_BINDINGS(whisper_web) {
#ifdef WHISPER_WEB_GPU
    emscripten::function("load", &load, emscripten::async());
    emscripten::function("transcribe", &transcribe, emscripten::async());
    emscripten::function("devices", &devices, emscripten::async());
#else
    emscripten::function("load", &load);
    emscripten::function("transcribe", &transcribe);
    emscripten::function("devices", &devices);
#endif
    emscripten::function("set_audio", &set_audio);
}
