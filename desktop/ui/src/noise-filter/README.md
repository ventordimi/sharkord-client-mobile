# DPDFNet

The noise suppression model is [DPDFNet](https://huggingface.co/Ceva-IP/DPDFNet) by
Ceva, Inc. (Apache-2.0), revision `3b0a4ee55df8`, `onnx/baseline.onnx`. It was converted with
[fast-dpdfnet](https://github.com/suyash-singh101/fast-dpdfnet) by Suyash Singh
(Apache-2.0), commit `87b4d58`:

```bash
fast-dpdfnet optimize --model dpdfnet_baseline.onnx --mode bt --chunk-frames 2
```

- `ui/public/noise-filter/dpdfnet.onnx` is its `dpdfnet_baseline_bt_t2_qint8.onnx`, unchanged.
- `parameters.json` holds what the converter puts into the model's metadata.
- `filter.js` is `src/fast_dpdfnet/streamer.py` in JavaScript, for one voice.
- The runtime is [ONNX Runtime Web](https://onnxruntime.ai) (MIT).
