// Unmodified pure Python wheels. The build and the notebook both check these pins.
// All required dependencies, including narwhals for Plotly, are in the Pyodide lock.
export const wheels = {
  seaborn: { file: "seaborn-0.13.2-py3-none-any.whl", sha256: "636f8336facf092165e27924f223d3c62ca560b1f2bb5dff7ab7fad265361987" },
  plotly: { file: "plotly-7.2.0-py3-none-any.whl", sha256: "51ed86a5e71b0abfe4df9679a1da0564f9e7e93d5dc7cb35d433256b2cfce854" },
};
