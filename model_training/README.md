# Model training

This folder separates model work from the Pi runtime and website.

- `PH_Sensor_Kaggle.ipynb` is the measured-data model workflow. Train on labeled samples collected with the same sensor arrangement and protocol; use session-separated evaluation before treating results as evidence for deployment.
- `Freshwater_Benchmark.ipynb` is a separate benchmark using a public freshwater dataset. Its water-quality target does not contain compound identity or the indicator RGB labels needed for live chemical identification.
- `ph_sensor_lab.example.csv` is a schema/template only. It is not a measured training dataset.

## Run locally

Install Python 3, then:

```bash
python3 -m pip install numpy pandas scikit-learn jupyter
jupyter notebook PH_Sensor_Kaggle.ipynb
```

For model training, provide a private, measured `ph_sensor_lab.csv` using the template's columns. Do not commit private sample records or credentials. The notebook's smoke/simulated data is useful for pipeline checks and must not be reported as experimental sensor performance.

The Pi agent currently reports calibrated sensor readings and keeps compound identity blank unless a measured-data model is separately validated and integrated. See the project README for the hardware and system flow.
