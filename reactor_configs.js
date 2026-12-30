window.REACTOR_CONFIG_REGISTRY = {
    "PNU-VWR": {
        "omniscientMode": "enable",
        "nominalPower": 1.0e6,
        "tripSetpoints": {
            "power": 120.0,             // [%]
            "powerRate": 10.0,         // [%/s]
            "fuelTemp": 200.0,         // [C]
            "coolantTemp": 80.0      // [C]
        },
        "neutronGenerationTime": 0.0001,
        "delayedNeutronGroups": [
            { "beta": 0.000215, "lambda": 0.0124 },
            { "beta": 0.001424, "lambda": 0.0305 },
            { "beta": 0.001274, "lambda": 0.111 },
            { "beta": 0.002568, "lambda": 0.301 },
            { "beta": 0.000748, "lambda": 1.14 },
            { "beta": 0.000273, "lambda": 3.01 }
        ],
        "excessReactivity": 402.8,
        "referenceTemperature": 20.0,
        "DDRCS": { "samplingWindow": 2.0 },
        "powerConversionFactor": 1.0e-8,           // 1.0e-8 W/dps at -1.0 $
        "sources": [                                         //       [dps]                               [s]                            [s]
            { "name": "Bg", "type": "background", "strength": 2.1e03 },
            { "name": "S1", "type": "external",       "strength": 3.2e10, "insertionTime": 3.0, "withdrawalTime": 3.0 },
            { "name": "S2", "type": "external",       "strength": 5.4e09, "insertionTime": 3.0, "withdrawalTime": 3.0 }
        ],
        "detectors": [      //    [cps/W]                         [cps]                           [-]
            { "name": "Ch1", "sensitivity": 1.6e-3, "fixedNoise": 0.230, "relativeNoise": 0.010 },
            { "name": "Ch2", "sensitivity": 5.4e-3, "fixedNoise": 0.120, "relativeNoise": 0.005, "primary": true },
            { "name": "Ch3", "sensitivity": 3.2e-3, "fixedNoise": 0.180, "relativeNoise": 0.015 }
        ],
        "crdmLocation": "top",
        "controlRods": [
            { "name": "SR", "type": "safety", "scramTime": 0.5, "driveSpeed": 10.0, "worth": -1054.0, "worthProfile": "sine" },
            { "name": "CR1", "type": "regulation", "scramTime": 0.5, "driveSpeed": 10.0, "worth": -435.0, "worthProfile": "sine" },
            { "name": "CR2", "type": "regulation", "scramTime": 0.5, "driveSpeed": 10.0, "worth": -435.0, "worthProfile": "sine" },
            { "name": "FR", "type": "regulation", "scramTime": 0.5, "driveSpeed": 10.0, "worth": -187.0, "worthProfile": [[0, 0], [20, 0.1], [50, 0.5], [80, 0.9], [100, 1]] }
        ],
        "heatTransfer": {
            "fuelToCool":  { "h": 700.0, "area": 28.1 },
            "coolToEnv":   { "h": 2.0, "area": 20.98 }
        },
//     "fuel", "moderator", "coolant", "reflector", "environment"
        "fuel": { "description": "UO2 / Zr-clad", "mass": 621.1, "cp": 241.3, "temperature": 20.0, "reactivityCoefficient": -1.5651 },
//        "environment": { "description": "Air", "mass": 1.0e8, "cp": 1005.0, "temperature": 20.0 },
        "coolant": { "description": "H2O", "mass": 679.4, "cp": 4186.0, "temperature": 20.0, "reactivityCoefficient": -14.20, "inletTemp": 20.0, "maxFlowRate": 10.0, "pumpTimeConstant": 1.0, "referenceFlowRate": 30.0 }
                                                           //   [kg]      [J/(kg·K)]                     [C]                                [pcm/K]              [C]                      [kg/s]                       [s]                               [kg/s]
    },

    "AGN-201K": {
        "nominalPower": 10,
        "tripSetpoints": {
            "power": 120,
            "powerRate": 10.0,
            "fuelTemp": 40,
            "modTemp": 40
        },
        "omniscientMode": "enable",
        "neutronGenerationTime": 0.0001,
        "delayedNeutronGroups": [
            { "beta": 0.000215, "lambda": 0.0124 },
            { "beta": 0.001424, "lambda": 0.0305 },
            { "beta": 0.001274, "lambda": 0.111 },
            { "beta": 0.002568, "lambda": 0.301 },
            { "beta": 0.000748, "lambda": 1.14 },
            { "beta": 0.000273, "lambda": 3.01 }
        ],
        "excessReactivity": 180.0,
        "referenceTemperature": 20.0,
        "DDRCS": { "samplingWindow": 2.0 },
        "fuel": { "description": "UO2", "mass": 3.923, "cp": 235.0, "temperature": 20.0, "reactivityCoefficient": 0 },
        "moderator": { "description": "Polyethylene", "mass": 12.105, "cp": 2300.0, "temperature": 20.0, "reactivityCoefficient": -27.5 },
        "reflector": { "description": "Graphite & Lead", "mass": 500.0, "cp": 710.0, "temperature": 20.0, "reactivityCoefficient": -2.0 },
        "environment": { "description": "Water", "mass": 1000.0, "cp": 1005.0, "temperature": 20.0 },
        "heatTransfer": {
            "fuelToMod": { "h": "infinite", "area": 1.0 },
            "modToRef": { "h": 0.5, "area": 5.0 },
            "refToEnv": { "h": 0.2, "area": 10.0 }
        },
        "powerConversionFactor": 1e-11,
        "sources": [
            { "name": "Bg", "strength": 1e3, "type": "background" },
            { "name": "S1", "strength": 3.7e8, "type": "external", "insertionTime": 3.0, "withdrawalTime": 3.0 }
        ],
        "detectors": [
            { "name": "Ch1", "sensitivity": 1.8e4, "fixedNoise": 0.10, "relativeNoise": 0.03 },
            { "name": "Ch2", "sensitivity": 5.3e4, "fixedNoise": 0.05, "relativeNoise": 0.02, "primary": true },
            { "name": "Ch3", "sensitivity": 1.2e5, "fixedNoise": 0.20, "relativeNoise": 0.05 }
        ],
        "crdmLocation": "bottom",
        "controlRods": [
            { "name": "SR1", "type": "safety", "scramTime": 0.25, "driveSpeed": 10.0, "worth": 650.0, "worthProfile": "sine" },
            { "name": "SR2", "type": "safety", "scramTime": 0.25, "driveSpeed": 10.0, "worth": 650.0, "worthProfile": "sine" },
            { "name": "CR", "type": "regulation", "scramTime": 0.25, "driveSpeed": 10.0, "worth": 650.0, "worthProfile": "sine" },
            { "name": "FR", "type": "regulation", "scramTime": 0.25, "driveSpeed": 10.0, "worth": 325.0, "worthProfile": [[0, 0], [20, 0.1], [50, 0.5], [80, 0.9], [100, 1]] }
        ]
    }
};
