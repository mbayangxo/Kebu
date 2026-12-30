#!/usr/bin/env bash
# Separate processes release the native ONNX heap between model suites.
set -eu
export KEBU_SEGMENTATION_MODEL_CACHE_DIR="${KEBU_SEGMENTATION_MODEL_CACHE_DIR:?Set the local model cache path}"
export KEBU_RUN_SEGMENTATION_MODEL_TESTS=1 OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1 MALLOC_ARENA_MAX=2
for file in Xenova/modnet/onnx/model.onnx Xenova/slimsam-77-uniform/onnx/{vision_encoder,prompt_encoder_mask_decoder}.onnx onnx-community/BiRefNet_lite-ONNX/onnx/model_fp16.onnx; do
  test -s "$KEBU_SEGMENTATION_MODEL_CACHE_DIR/$file" || { echo "Missing local weight: $file"; exit 1; }
done
if [[ -z "${KEBU_JEMALLOC_PATH:-}" ]] && command -v ldconfig >/dev/null; then
  KEBU_JEMALLOC_PATH=$(ldconfig -p | awk '$1 == "libjemalloc.so.2" && !found { print $NF; found = 1 }')
fi
if [[ -n "${KEBU_JEMALLOC_PATH:-}" ]]; then
  test -r "$KEBU_JEMALLOC_PATH" || exit 1
  echo "Using system jemalloc for the pinned segmentation models."
  export LD_PRELOAD="$KEBU_JEMALLOC_PATH" MALLOC_CONF=dirty_decay_ms:0,muzzy_decay_ms:0,narenas:2
fi
if [[ "${1:-}" == production ]]; then
  export KEBU_RUN_SEGMENTATION_PRODUCTION_TESTS=1
  exec node_modules/.bin/vitest run tests/create/segmentation-engine-birefnet-production.test.ts --maxWorkers=1
fi
status=0
for suite in tests/create/segmentation-engine.test.ts tests/create/segmentation-engine-birefnet-{architecture,gown}.test.ts; do
  node_modules/.bin/vitest run "$suite" --maxWorkers=1 || status=1
done
exit "$status"
