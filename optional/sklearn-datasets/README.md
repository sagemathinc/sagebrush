# @sagebrush/sklearn-datasets

The data of `sklearn.datasets`' bundled toy datasets (`load_wine`, `load_iris`, `load_breast_cancer` and `load_digits`), about 237 KB, as a package of its own. `@sagebrush/sklearn` lists it in `optional_requires`: a loader imports it when called, so `import sklearn` doesn't fetch it. Its modules hold only string constants (`CSV` or `GZIP_BASE64`, and `DESCR`); the loaders, and their tests, are sklearn's (`optional/sklearn/py/sklearn/datasets/__init__.py`, `optional/sklearn/tests/test_datasets.py`).

`optional/sklearn/tests/gen-data.py` writes the modules; `python3 -I optional/sklearn/tests/gen-manifest.py optional/sklearn-datasets` writes `sagebrush.json`.

## Notices

See `NOTICE.md`.
