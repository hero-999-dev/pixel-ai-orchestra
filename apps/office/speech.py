"""Voice activity detection and transcription for Pixel AI Orchestra. Local, no network or disk recording."""
from pathlib import Path
import json
import io
import importlib.util
import os
import sys

os.environ['HF_HUB_OFFLINE'] = '1'
os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'
os.environ['OMP_NUM_THREADS'] = '3'


def model_path():
    for package in ('faster_whisper','av','ctranslate2','onnxruntime'):
        if importlib.util.find_spec(package) is None:
            raise ModuleNotFoundError(package)
    root = Path(os.environ.get('LOCALAPPDATA') or Path.home()/'.local/share')/'PixelOffice'/'models'
    for m in ['small','base','tiny']:
        for p in (root/m, *((Path.home()/'.cache/huggingface/hub')/
                  ('models--Systran--faster-whisper-'+m)/'snapshots').glob('*')):
            try:
                if ((p/'model.bin').stat().st_size>30_000_000 and
                        (p/'tokenizer.json').stat().st_size>100_000 and
                        (p/'config.json').stat().st_size>0):
                    return p
            except OSError:
                continue
    raise FileNotFoundError('Local model unavailable')


def recognize(audio, lang):
    from faster_whisper import WhisperModel
    if not audio or len(audio)>48*1024*1024:
        raise ValueError('Voice clip is too large or empty')
    model = WhisperModel(str(model_path()), device='cpu', compute_type='int8',
                         cpu_threads=min(4,os.cpu_count() or 2),local_files_only=True)
    segments, info = model.transcribe(io.BytesIO(audio), language=lang if lang in ('en','tr','pl','de','fr','it','es','pt') else None,
                 vad_filter=True, vad_parameters={'min_silence_duration_ms':520, 'speech_pad_ms':320},
                 beam_size=3, condition_on_previous_text=False, without_timestamps=True,
                 initial_prompt='Astra, Fable, Opus, Claude, Gemini, Grok, Pixel Pomo, Pixel AI Orchestra.' if lang=='tr' else None)
    parts = [s.text.strip() for s in segments if s.no_speech_prob < .84 and s.text.strip()]
    return {'text':' '.join(parts).strip(),'language':info.language,'seconds':round(info.duration,1)}


if __name__ == '__main__':
    try:
        lang = sys.argv[1] if len(sys.argv)>1 else 'tr'
        if lang=='check':
            p=model_path()
            family=p.name if p.name in ('small','base','tiny') else p.parent.parent.name.rsplit('-',1)[-1]
        print(json.dumps({'model':family} if lang=='check' else
                         recognize(sys.stdin.buffer.read(48*1024*1024+1),lang), ensure_ascii=True))
    except Exception as exc:
        print(json.dumps({'error':type(exc).__name__}))
        sys.exit(1)
