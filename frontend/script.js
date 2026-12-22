
// =====================================
// CLIMATERISK AI - MAIN JAVASCRIPT
// =====================================

// 1. SIDEBAR PAGE NAVIGATION

const navLinks = document.querySelectorAll(".nav-link");
const pages = document.querySelectorAll(".page");
const pageTitle = document.getElementById("page-title");
let authenticatedUser = null;
let csrfToken = "";
let csrfTokenRequest = null;

const pagePermissions = {
    dashboard: "dashboard",
    prediction: "risk-prediction",
    map: "climate-map",
    "digital-twin": "digital-twin",
    vulnerability: "vulnerability",
    alerts: "alerts",
    preparedness: "preparedness"
};

const titles = {
    dashboard: "Climate Dashboard",
    prediction: "AI Risk Prediction",
    map: "Climate Risk Map",
    "digital-twin": "Digital Twin Simulation",
    vulnerability: "Vulnerability Analysis",
    alerts: "Alerts & Warnings",
    preparedness: "Community Preparedness",
    account: "ClimateRisk AI Account",
    "admin-dashboard": "Admin Dashboard"
};

function openPage(pageId) {
    const requiredPermission = pagePermissions[pageId];
    if (requiredPermission && !authenticatedUser) {
        pageId = "account";
        showAccountScreen("loginScreen");
        setAccountStatus("Sign in to access ClimateRisk AI.", true);
    } else if (
        pageId === "admin-dashboard" &&
        authenticatedUser?.role !== "admin"
    ) {
        pageId = "account";
        showAccountScreen("accessDeniedScreen");
    } else if (
        requiredPermission &&
        authenticatedUser?.role !== "admin" &&
        !authenticatedUser?.permissions?.includes(requiredPermission)
    ) {
        pageId = "account";
        document.getElementById("accessDeniedMessage").textContent =
            "Your account does not have permission to access this feature.";
        showAccountScreen("accessDeniedScreen");
    }

    pages.forEach(page => page.classList.remove("active"));
    navLinks.forEach(link => link.classList.remove("active"));

    const selectedPage = document.getElementById(pageId);
    if (!selectedPage) return;

    selectedPage.classList.add("active");

    const selectedLink = document.querySelector(
        `.nav-link[data-page="${pageId}"]`
    );

    if (selectedLink) selectedLink.classList.add("active");

    if (pageTitle) {
        pageTitle.textContent = titles[pageId] || "ClimateRisk AI";
    }

    if (pageId === "map") {
        setTimeout(() => {
            initializeClimateMap();
            if (climateMap) climateMap.invalidateSize();
        }, 200);
    }

    if (pageId === "account" && authenticatedUser) {
        loadAccountProfile();
    }
    if (pageId === "admin-dashboard") {
        loadAdminDashboard();
    }
}

navLinks.forEach(link => {
    link.addEventListener("click", function(event) {
        event.preventDefault();
        openPage(this.dataset.page);
    });
});

document.querySelectorAll("[data-page]").forEach(button => {
    if (button.classList.contains("nav-link")) return;

    button.addEventListener("click", function() {
        openPage(this.dataset.page);
    });
});

document.getElementById("accountShortcut")?.addEventListener(
    "click",
    () => openPage("account")
);

// 2. RAINFALL ANALYTICS CHART

const rainfallCanvas = document.getElementById("rainfallChart");

if (rainfallCanvas && typeof Chart !== "undefined") {
    new Chart(rainfallCanvas, {
        type: "line",
        data: {
            labels: [
                "Jan", "Feb", "Mar", "Apr", "May", "Jun",
                "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
            ],
            datasets: [{
                label: "Rainfall (mm)",
                data: [
                    45, 60, 75, 55, 110, 180,
                    220, 195, 150, 120, 80, 50
                ],
                borderColor: "#27c5e8",
                backgroundColor: "rgba(39, 197, 232, 0.12)",
                borderWidth: 3,
                fill: true,
                tension: 0.4,
                pointRadius: 3,
                pointBackgroundColor: "#27c5e8"
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    labels: { color: "#b6c7d9" }
                }
            },
            scales: {
                x: {
                    ticks: { color: "#879bb2" },
                    grid: { color: "rgba(255,255,255,0.04)" }
                },
                y: {
                    beginAtZero: true,
                    ticks: { color: "#879bb2" },
                    grid: { color: "rgba(255,255,255,0.06)" }
                }
            }
        }
    });
}


// 3. CLIMATE RISK DISTRIBUTION CHART

const riskCanvas = document.getElementById("riskChart");

if (riskCanvas && typeof Chart !== "undefined") {
    new Chart(riskCanvas, {
        type: "doughnut",
        data: {
            labels: [
                "Low Risk", "Moderate Risk",
                "High Risk", "Very High Risk"
            ],
            datasets: [{
                data: [35, 30, 23, 12],
                backgroundColor: [
                    "#29c99a", "#e8c45b",
                    "#f39a48", "#ed6262"
                ],
                borderWidth: 2,
                borderColor: "#14243a",
                hoverOffset: 8
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: "65%",
            plugins: {
                legend: {
                    position: "bottom",
                    labels: {
                        color: "#b6c7d9",
                        padding: 15,
                        usePointStyle: true
                    }
                }
            }
        }
    });
}


// 4. INDIA CLIMATE RISK MAP

const indiaStates = [
    { name: "Andhra Pradesh", slug: "andhra-pradesh" },
    { name: "Arunachal Pradesh", slug: "arunachal-pradesh" },
    { name: "Assam", slug: "assam" },
    { name: "Bihar", slug: "bihar" },
    { name: "Chhattisgarh", slug: "chhattisgarh" },
    { name: "Goa", slug: "goa" },
    { name: "Gujarat", slug: "gujarat" },
    { name: "Haryana", slug: "haryana" },
    { name: "Himachal Pradesh", slug: "himachal-pradesh" },
    { name: "Jharkhand", slug: "jharkhand" },
    { name: "Karnataka", slug: "karnataka" },
    { name: "Kerala", slug: "kerala" },
    { name: "Madhya Pradesh", slug: "madhya-pradesh" },
    { name: "Maharashtra", slug: "maharashtra" },
    { name: "Manipur", slug: "manipur" },
    { name: "Meghalaya", slug: "meghalaya" },
    { name: "Mizoram", slug: "mizoram" },
    { name: "Nagaland", slug: "nagaland" },
    { name: "Odisha", slug: "odisha" },
    { name: "Punjab", slug: "punjab" },
    { name: "Rajasthan", slug: "rajasthan" },
    { name: "Sikkim", slug: "sikkim" },
    { name: "Tamil Nadu", slug: "tamil-nadu" },
    { name: "Telangana", slug: "telangana" },
    { name: "Tripura", slug: "tripura" },
    { name: "Uttar Pradesh", slug: "uttar-pradesh" },
    { name: "Uttarakhand", slug: "uttarakhand" },
    { name: "West Bengal", slug: "west-bengal" },

    { name: "Andaman and Nicobar Islands", slug: "andaman-and-nicobar-islands" },
    { name: "Chandigarh", slug: "chandigarh" },
    { name: "Dadra & Nagar Haveli and Daman & Diu", slug: "dadra-and-nagar-haveli-and-daman-and-diu" },
    { name: "Delhi", slug: "delhi" },
    { name: "Jammu and Kashmir", slug: "jammu-and-kashmir" },
    { name: "Ladakh", slug: "ladakh" },
    { name: "Lakshadweep", slug: "lakshadweep" },
    { name: "Puducherry", slug: "puducherry" }
];

const stateSelect = document.getElementById("stateSelect");
const districtSelect = document.getElementById("districtSelect");
const citySelect = document.getElementById("citySelect");

const selectedLocation = document.getElementById("selectedLocation");
const mapRiskLevel = document.getElementById("mapRiskLevel");
const mapWeatherInfo = document.getElementById("mapWeatherInfo");

let climateMap = null;
let baseMapTileLayer = null;
let baseMapTileTimer = null;
let baseMapTileProviderIndex = 0;
let baseMapTileProviderLoaded = false;
let indiaBoundaryLayer = null;
let districtBoundaryLayer = null;
let hazardLayers = {};
let currentDistrictData = [];
let currentStateName = "";
let cityLoadRequestId = 0;
let stateLoadRequestId = 0;
let citySelectionRequestId = 0;
let urbanLocalBodyData = null;
let urbanLocalBodyDataPromise = null;
let selectedCityMarker = null;
let selectedRiskLayer = null;
let selectedDistrictLayer = null;
let digitalTwinBaselineLayer = null;
let digitalTwinScenarioLayer = null;
let digitalTwinSelection = null;
let digitalTwinSimulationRequestId = 0;
let mapLocationSelectionMade = false;
let geocodingQueue = Promise.resolve();
let lastGeocodingRequestAt = 0;

const INDIA_MAP_URL =
    "https://cdn.jsdelivr.net/gh/udit-001/india-maps-data@main/geojson/india.geojson";

const STATE_MAP_BASE =
    "https://cdn.jsdelivr.net/gh/udit-001/india-maps-data@main/geojson/states/";

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const GEOCODING_CACHE_KEY = "climaterisk-osm-geocoding-v1";
const GEOCODING_ENDPOINT_KEY = "climaterisk-geocoding-endpoint";
const GEOCODING_MIN_INTERVAL_MS = 1100;

function isLoopbackHost(hostname) {
    return hostname === "localhost" ||
        hostname === "127.0.0.1" ||
        hostname === "[::1]";
}

function getLocalClimateRiskApiUrl(path) {
    return new URL(path, "http://127.0.0.1:5000").toString();
}

function getClimateRiskApiUrl() {
    if (
        window.location.protocol === "file:" ||
        (
            isLoopbackHost(window.location.hostname) &&
            window.location.port !== "5000"
        )
    ) {
        return getLocalClimateRiskApiUrl("/api/climate-risk");
    }
    return new URL("/api/climate-risk", window.location.origin).toString();
}

function getGeocodingApiUrl() {
    if (
        window.location.protocol === "file:" ||
        (
            isLoopbackHost(window.location.hostname) &&
            window.location.port !== "5000"
        )
    ) {
        return getLocalClimateRiskApiUrl("/api/geocode");
    }
    return new URL("/api/geocode", window.location.origin).toString();
}

function getDigitalTwinApiUrl() {
    if (
        window.location.protocol === "file:" ||
        (
            isLoopbackHost(window.location.hostname) &&
            window.location.port !== "5000"
        )
    ) {
        return getLocalClimateRiskApiUrl("/api/digital-twin/simulate");
    }
    return new URL(
        "/api/digital-twin/simulate",
        window.location.origin
    ).toString();
}

function getAuthApiUrl(endpoint) {
    const path = `/api/auth/${endpoint}`;
    if (
        window.location.protocol === "file:" ||
        (
            isLoopbackHost(window.location.hostname) &&
            window.location.port !== "5000"
        )
    ) {
        const host = window.location.protocol === "file:"
            ? "127.0.0.1"
            : window.location.hostname;
        return new URL(path, `http://${host}:5000`).toString();
    }
    return new URL(path, window.location.origin).toString();
}

const URBAN_LOCAL_BODY_DATA_URL = new URL(
    "data/india_urban_local_bodies.json",
    document.currentScript.src
);


function loadUrbanLocalBodyData() {
    if (!urbanLocalBodyDataPromise) {
        urbanLocalBodyDataPromise = fetch(URBAN_LOCAL_BODY_DATA_URL)
            .then(response => {
                if (!response.ok) {
                    throw new Error(
                        `Local urban local body data could not load (${response.status})`
                    );
                }
                return response.json();
            })
            .then(data => {
                if (
                    !data ||
                    !data.metadata ||
                    !Array.isArray(data.states) ||
                    !Array.isArray(data.districts) ||
                    !Array.isArray(data.urbanLocalBodies) ||
                    data.states.length !==
                        data.metadata.counts.statesAndUnionTerritories ||
                    data.urbanLocalBodies.length !==
                        data.metadata.counts.urbanLocalBodies
                ) {
                    throw new Error("Local urban local body data is invalid");
                }

                urbanLocalBodyData = data;
                return data;
            })
            .catch(error => {
                urbanLocalBodyDataPromise = null;
                throw error;
            });
    }

    return urbanLocalBodyDataPromise;
}


function normalizeStateSlug(name) {
    return name
        .trim()
        .toLocaleLowerCase()
        .replace(/&/g, " and ")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .replace(/^the-/, "");
}


function findLgdState(state) {
    if (!urbanLocalBodyData || !state) return null;

    return urbanLocalBodyData.states.find(
        item => normalizeStateSlug(item.name) === state.slug
    ) || null;
}


function findLgdDistrict(stateCode, districtName) {
    if (!urbanLocalBodyData) return null;

    const normalizedName = normalizeAdministrativeName(districtName);
    return urbanLocalBodyData.districts.find(
        item =>
            item.stateCode === stateCode &&
            matchesAdministrativeName(item.name, normalizedName)
    ) || null;
}

function normalizeAdministrativeName(name) {
    return String(name || "")
        .trim()
        .toLocaleLowerCase()
        .replace(/&/g, " and ")
        .replace(/\bmetropolitan\b/g, "metro")
        .replace(/^the\s+/, "")
        .replace(/\s+(district|taluk|tehsil|subdistrict)$/i, "")
        .replace(/[^a-z0-9]/g, "");
}


// Load a real street-map baselayer and automatically try alternatives if a
// provider is blocked, unavailable, or returns no map tiles.
function startClimateBaseMapTiles() {
    if (!climateMap) return;
    // Do not use OSM's standard public tile server first: this site has
    // received an explicit 403 usage-policy block from that server.
    const providers = [
        {
            name: "Esri World Street Map",
            url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
            options: {
                maxZoom: 19,
                attribution: 'Tiles &copy; Esri'
            }
        },
        {
            name: "CARTO Positron",
            url: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
            options: {
                subdomains: "abcd",
                maxZoom: 20,
                attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
            }
        },
        {
            name: "OpenStreetMap",
            url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
            options: {
                maxZoom: 19,
                attribution: '&copy; OpenStreetMap contributors'
            }
        }
    ];

    if (baseMapTileTimer) {
        clearTimeout(baseMapTileTimer);
        baseMapTileTimer = null;
    }
    if (baseMapTileLayer && climateMap.hasLayer(baseMapTileLayer)) {
        climateMap.removeLayer(baseMapTileLayer);
    }

    baseMapTileProviderLoaded = false;
    if (baseMapTileProviderIndex >= providers.length) {
        baseMapTileProviderIndex = 0;
    }

    const provider = providers[baseMapTileProviderIndex];
    const thisIndex = baseMapTileProviderIndex;
    baseMapTileLayer = L.tileLayer(provider.url, provider.options);

    baseMapTileLayer.once("tileload", () => {
        if (thisIndex !== baseMapTileProviderIndex) return;
        baseMapTileProviderLoaded = true;
        if (baseMapTileTimer) {
            clearTimeout(baseMapTileTimer);
            baseMapTileTimer = null;
        }
        console.info("[Climate Map] Street map loaded from " + provider.name + ".");
    });

    baseMapTileLayer.once("tileerror", () => {
        if (thisIndex !== baseMapTileProviderIndex || baseMapTileProviderLoaded || !climateMap) return;
        if (baseMapTileTimer) {
            clearTimeout(baseMapTileTimer);
            baseMapTileTimer = null;
        }
        console.warn("[Climate Map] Tile error from " + provider.name + "; trying next provider.");
        baseMapTileProviderIndex = thisIndex + 1;
        if (baseMapTileProviderIndex < providers.length) {
            startClimateBaseMapTiles();
        } else {
            showMapMessage("Street map tiles could not be reached from the available providers. Check the network or browser content blocker.");
        }
    });

    baseMapTileLayer.addTo(climateMap);
    baseMapTileTimer = setTimeout(() => {
        if (baseMapTileProviderLoaded || !climateMap || thisIndex !== baseMapTileProviderIndex) return;
        console.warn("[Climate Map] Tile timeout from " + provider.name + "; trying next provider.");
        baseMapTileProviderIndex = thisIndex + 1;
        if (baseMapTileProviderIndex < providers.length) {
            startClimateBaseMapTiles();
        } else {
            showMapMessage("Street map tiles could not be reached from the available providers. Check the network or browser content blocker.");
        }
    }, 7000);
}
// Initialize map only once

function initializeClimateMap() {
    const mapElement = document.getElementById("climateMap");

    if (!mapElement || typeof L === "undefined") {
        console.error("Leaflet or map container is missing.");
        return;
    }

    if (climateMap) {
        climateMap.invalidateSize();
        return;
    }

    climateMap = L.map("climateMap", {
        zoomControl: true,
        minZoom: 4,
        maxZoom: 18
    }).setView([22.5, 79], 4);

    L.Icon.Default.mergeOptions({
        iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
        iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
        shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png"
    });

    startClimateBaseMapTiles();

    loadIndiaBoundary();
    populateStateDropdown();
    setupHazardLayers();
    setupGeocodingEndpointSetting();
}


// Load India map boundary

async function loadIndiaBoundary() {
    try {
        const response = await fetch(INDIA_MAP_URL);
        if (!response.ok) throw new Error("India map data unavailable");

        const geoData = await response.json();

        indiaBoundaryLayer = L.geoJSON(geoData, {
            style: {
                color: "#27c5e8",
                weight: 1.5,
                fillColor: "#153c58",
                fillOpacity: 0.12
            }
        }).addTo(climateMap);

        if (!mapLocationSelectionMade) {
            climateMap.fitBounds(indiaBoundaryLayer.getBounds(), {
                animate: false
            });
        }

    } catch (error) {
        console.error("India boundary error:", error);
        showMapMessage("India boundary could not load. Check your internet connection.");
    }
}


// Fill all 28 States and 8 UTs

function populateStateDropdown() {
    if (!stateSelect) return;

    stateSelect.innerHTML = '<option value="">Select State / UT</option>';

    indiaStates.forEach(state => {
        const option = document.createElement("option");
        option.value = state.slug;
        option.textContent = state.name;
        stateSelect.appendChild(option);
    });

    stateSelect.addEventListener("change", handleStateChange);
    districtSelect?.addEventListener("change", handleDistrictChange);
    citySelect?.addEventListener("change", handleCityChange);
    document.getElementById("countrySelect")?.addEventListener("change", () => {
        stateSelect.value = "";
        handleStateChange();
    });
}


// State selection

async function handleStateChange() {
    const requestId = ++stateLoadRequestId;
    const selected = indiaStates.find(
        state => state.slug === stateSelect.value
    );

    mapLocationSelectionMade = Boolean(selected);
    clearSelectedCityMarker();
    clearSelectedDistrictLayer();
    clearDigitalTwinComparisonLayers();
    clearDigitalTwinSelection("Select a city and load its forecast baseline.");
    renderClimateRiskPanels(
        null,
        "",
        selected ? "Choose a district and city to run a location-specific forecast." :
            "Select a state or union territory."
    );
    resetSelect(districtSelect, "Select District");
    resetSelect(citySelect, "Select City / Town");
    citySelectionRequestId += 1;
    cityLoadRequestId += 1;
    currentDistrictData = [];
    currentStateName = selected ? selected.name : "";

    if (districtBoundaryLayer) {
        climateMap.removeLayer(districtBoundaryLayer);
        districtBoundaryLayer = null;
    }

    if (!selected) {
        if (indiaBoundaryLayer) {
            climateMap.fitBounds(indiaBoundaryLayer.getBounds(), {
                animate: false
            });
        } else {
            climateMap.setView([22.5, 79], 4, { animate: false });
        }
        updateLocationInfo("India", "Select a state or UT");
        return;
    }

    updateLocationInfo(selected.name, "Loading district data...");

    try {
        let lgdState = null;
        try {
            const data = await loadUrbanLocalBodyData();
            lgdState = findLgdState(selected);
            if (!lgdState) {
                throw new Error("The selected state has no LGD code in the local dataset");
            }
        } catch (error) {
            console.error("Local urban local body data error:", error);
        }

        const response = await fetch(
            STATE_MAP_BASE + selected.slug + ".geojson"
        );

        if (!response.ok) {
            throw new Error("State district data unavailable");
        }

        const geoData = await response.json();
        if (requestId !== stateLoadRequestId) return;

        currentDistrictData = geoData.features || [];

        districtBoundaryLayer = L.geoJSON(geoData, {
            style: {
                color: "#27c5e8",
                weight: 1.2,
                fillColor: "#1685a8",
                fillOpacity: 0.15
            },
            onEachFeature: (feature, layer) => {
                const districtName = getDistrictName(feature.properties);
                layer.bindTooltip(districtName);
                layer.on("click", () => {
                    selectDistrictByName(districtName);
                });
            }
        }).addTo(climateMap);

        climateMap.fitBounds(districtBoundaryLayer.getBounds(), {
            animate: false
        });

        const districtNames = [...new Set(
            currentDistrictData
                .map(feature => getDistrictName(feature.properties))
                .filter(Boolean)
        )].sort();

        districtNames.forEach(name => {
            const option = document.createElement("option");
            const lgdDistrict = lgdState
                ? findLgdDistrict(lgdState.code, name)
                : null;
            option.value = lgdDistrict ? lgdDistrict.code : name;
            option.textContent = name;
            option.dataset.mapName = name;
            if (lgdDistrict) {
                option.dataset.lgdCode = lgdDistrict.code;
            }
            districtSelect.appendChild(option);
        });

        districtSelect.disabled = false;

        updateLocationInfo(
            selected.name,
            districtNames.length + " district areas loaded" +
                (lgdState ? "" : "; local urban local body data unavailable")
        );

    } catch (error) {
        if (requestId !== stateLoadRequestId) return;

        console.error("State data error:", error);
        updateLocationInfo(
            selected.name,
            "District data could not load. Try another state."
        );
    }
}


// Read district name from GeoJSON attributes

function getDistrictName(properties = {}) {
    const possibleNames = [
        "district", "DISTRICT", "District",
        "dtname", "DTNAME", "DT_NAME",
        "name", "NAME_2", "shapeName",
        "district_name", "dt_name"
    ];

    for (const key of possibleNames) {
        if (properties[key]) return String(properties[key]);
    }

    return "Unnamed district";
}


// District selection

function selectDistrictByName(name) {
    if (!districtSelect) return;

    const option = [...districtSelect.options].find(
        item => item.dataset.mapName === name || item.textContent === name
    );

    if (option) {
        districtSelect.value = option.value;
        handleDistrictChange();
    }
}

function handleDistrictChange() {
    const option = districtSelect.options[districtSelect.selectedIndex];
    const districtName = option?.value
        ? option.dataset.mapName || option.textContent
        : "";
    const districtCode = option?.dataset.lgdCode || "";
    mapLocationSelectionMade = Boolean(districtName);
    clearSelectedCityMarker();
    clearSelectedDistrictLayer();
    clearDigitalTwinComparisonLayers();
    clearDigitalTwinSelection(
        "Select a city and load its forecast baseline.",
        districtName
            ? `${currentStateName} / ${districtName}`
            : currentStateName
    );
    renderClimateRiskPanels(
        null,
        districtName
            ? `${currentStateName} / ${districtName}`
            : currentStateName,
        districtName
            ? "Choose a city or town to run a location-specific forecast."
            : "Select a district to continue."
    );
    cityLoadRequestId += 1;
    citySelectionRequestId += 1;

    resetSelect(
        citySelect,
        districtName ? "Loading cities and urban local bodies..." : "Select City / Town"
    );

    if (!districtName) {
        if (districtBoundaryLayer) {
            climateMap.fitBounds(districtBoundaryLayer.getBounds(), {
                animate: false
            });
        }
        updateLocationInfo(
            currentStateName || "India",
            currentStateName ? "Select a district" : "Select a state or UT"
        );
        return;
    }

    const feature = currentDistrictData.find(
        item => getDistrictName(item.properties) === districtName
    );

    if (feature) {
        selectedDistrictLayer = L.geoJSON(feature, {
            style: {
                color: "#ffbd59",
                weight: 3,
                fillColor: "#ffbd59",
                fillOpacity: 0.25
            }
        }).addTo(climateMap);

        climateMap.fitBounds(selectedDistrictLayer.getBounds(), {
            animate: false
        });
    }

    updateLocationInfo(
        currentStateName + " / " + districtName,
        "District selected"
    );

    loadCitiesForDistrict(districtName, districtCode);
}


// Load cities and urban local bodies from the local LGD-derived dataset.
async function loadCitiesForDistrict(districtName, districtCode) {
    if (!citySelect) return;

    const requestId = ++cityLoadRequestId;
    citySelect.disabled = true;
    citySelect.innerHTML =
        '<option value="">Loading cities and urban local bodies...</option>';

    try {
        const data = await loadUrbanLocalBodyData();
        const selectedState = indiaStates.find(
            state => state.name === currentStateName
        );
        const lgdState = findLgdState(selectedState);
        if (!lgdState) {
            throw new Error("The selected state has no LGD code in the local dataset");
        }
        if (requestId !== cityLoadRequestId) return;

        const uniqueCities = new Map(
            data.urbanLocalBodies
                .filter(city =>
                    city.stateCode === lgdState.code &&
                    city.districtMappings.some(
                        district =>
                            (districtCode && district.code === districtCode) ||
                            matchesAdministrativeName(
                                district.name,
                                districtName
                            )
                    ) &&
                    typeof city.code === "string" &&
                    typeof city.name === "string" &&
                    city.name.trim()
                )
                .map(city => [city.code, city])
        );

        const sortedCities = [
            ...uniqueCities.values()
        ].sort((a, b) => a.name.localeCompare(b.name, "en-IN"));

        citySelect.innerHTML = '<option value="">Select City / Town</option>';

        sortedCities.forEach(city => {
            const option = document.createElement("option");
            option.value = city.code;
            option.textContent = city.type
                ? `${city.name} — ${city.type}`
                : city.name;
            option.dataset.cityName = city.name;
            option.dataset.districtName = districtName;
            if (city.type) option.dataset.cityType = city.type;
            if (city.coordinateSource?.url) {
                option.dataset.coordinateSource = city.coordinateSource.url;
            }

            const hasCoordinates =
                (typeof city.latitude === "number" ||
                    (typeof city.latitude === "string" &&
                        city.latitude.trim() !== "")) &&
                (typeof city.longitude === "number" ||
                    (typeof city.longitude === "string" &&
                        city.longitude.trim() !== ""));
            const latitude = Number(city.latitude);
            const longitude = Number(city.longitude);
            if (
                hasCoordinates &&
                Number.isFinite(latitude) &&
                Number.isFinite(longitude) &&
                latitude >= -90 &&
                latitude <= 90 &&
                longitude >= -180 &&
                longitude <= 180
            ) {
                option.dataset.lat = String(latitude);
                option.dataset.lon = String(longitude);
            }
            citySelect.appendChild(option);
        });

        if (sortedCities.length === 0) {
            citySelect.innerHTML =
                '<option value="">No urban local bodies with verified district mappings are listed for this district</option>';
        }

        citySelect.disabled = sortedCities.length === 0;

    } catch (error) {
        if (requestId !== cityLoadRequestId) return;

        console.error("Local urban local body data error:", error);

        citySelect.innerHTML = "";
        const errorOption = document.createElement("option");
        errorOption.value = "";
        errorOption.textContent =
            error.message || "City data unavailable. Check your connection and try again.";
        citySelect.appendChild(errorOption);

        citySelect.disabled = true;
    }
}


// City selection

async function handleCityChange() {
    const option = citySelect.options[citySelect.selectedIndex];
    if (!option) return;

    const requestId = ++citySelectionRequestId;
    const cityName = option.dataset.cityName || option.textContent;
    const districtName =
        option.dataset.districtName ||
        districtSelect.options[districtSelect.selectedIndex]?.dataset.mapName ||
        districtSelect.value;
    const locationName = [
        currentStateName,
        districtName,
        option.value ? cityName : ""
    ].filter(Boolean).join(" / ");
    clearDigitalTwinComparisonLayers();
    clearDigitalTwinSelection(
        option.value
            ? "Loading the selected city's weather forecast baseline..."
            : "Select a city and load its forecast baseline.",
        locationName
    );

    if (!option.value) {
        clearSelectedCityMarker();
        if (selectedDistrictLayer) {
            climateMap.fitBounds(selectedDistrictLayer.getBounds(), {
                animate: false
            });
        }
        updateLocationInfo(locationName, "Select a city or town");
        renderClimateRiskPanels(
            null,
            locationName,
            "Choose a city or town to run a location-specific forecast."
        );
        return;
    }

    mapLocationSelectionMade = true;
    clearSelectedCityMarker();
    renderClimateRiskPanels(
        null,
        locationName,
        "Resolving verified city coordinates before requesting climate analysis..."
    );

    if (!climateMap) {
        if (mapRiskLevel) mapRiskLevel.textContent = "Map unavailable";
        showMapMessage("The map is not ready; the selected city location was not changed.");
        return;
    }

    // Keep coordinates and their source local to this city-selection request.
    let coordinates = getValidCoordinates(
        option.dataset.lat,
        option.dataset.lon
    );
    let coordinateSource = option.dataset.coordinateSource || "";

    if (coordinates && !coordinateSource) {
        coordinateSource = "Local urban local body dataset (LGD)";
    }


    if (!coordinates) {
        climateMap.stop();
        if (selectedDistrictLayer) {
            climateMap.fitBounds(selectedDistrictLayer.getBounds(), {
                animate: false
            });
        }
        updateLocationInfo(locationName, "Looking up city coordinates...");
        showMapMessage(
            "Looking up the selected city using the configured geocoder, with a backup provider if needed."
        );

        try {
            let result = null;

            // First try the existing verified OSM geocoder/cache.
            try {
                result = await geocodeUrbanLocalBody(
                    cityName,
                    districtName,
                    currentStateName,
                    option.value
                );
            } catch (primaryError) {
                console.warn(
                    "[Location] Primary OpenStreetMap geocoding failed; trying backup provider.",
                    primaryError
                );
            }

            // The backup is independent of the protected /api/geocode proxy.
            if (!result) {
                console.info("[Location] Trying Open-Meteo geocoding fallback:", {
                    cityName,
                    districtName,
                    stateName: currentStateName
                });
                result = await geocodeAlertsLocation(
                    cityName,
                    districtName,
                    currentStateName
                );
            }

            if (requestId !== citySelectionRequestId) return;

            if (!result) {
                if (mapRiskLevel) mapRiskLevel.textContent = "Location not found";
                clearDigitalTwinSelection(
                    "No sufficiently matched city coordinates were found; baseline weather is unavailable.",
                    locationName
                );
                renderClimateRiskPanels(
                    null,
                    locationName,
                    "City coordinates could not be matched safely; climate-risk analysis was not requested."
                );
                showMapMessage(
                    `No sufficiently matched coordinates were found for ${cityName}, ` +
                    `${districtName}, ${currentStateName}. The map was not moved.`
                );
                return;
            }

            coordinates = getValidCoordinates(result.latitude, result.longitude);
            if (!coordinates) {
                throw new Error("The geocoding provider returned invalid coordinates.");
            }

            coordinateSource = result.sourceUrl || "Open-Meteo Geocoding API";
            console.info("[Location] Coordinates resolved:", {
                cityName,
                districtName,
                stateName: currentStateName,
                coordinates,
                source: result.sourceName || coordinateSource
            });
            option.dataset.lat = String(coordinates.latitude);
            option.dataset.lon = String(coordinates.longitude);
            option.dataset.coordinateSource = coordinateSource;
        } catch (error) {
            if (requestId !== citySelectionRequestId) return;

            console.error("[Location] City coordinate lookup failed:", error);
            if (mapRiskLevel) mapRiskLevel.textContent = "Coordinate lookup failed";
            clearDigitalTwinSelection(
                "City coordinates could not be verified; baseline weather is unavailable.",
                locationName
            );
            renderClimateRiskPanels(
                null,
                locationName,
                "City coordinates could not be verified; climate-risk analysis was not requested."
            );
            showMapMessage(
                "City coordinates could not be retrieved from either provider. " +
                "The map was not moved to an unverified location."
            );
            return;
        }
    }

    if (requestId !== citySelectionRequestId) return;
    updateLocationInfo(locationName, "Urban local body selected");
    climateMap.stop();
    climateMap.setView(
        [coordinates.latitude, coordinates.longitude],
        12,
        { animate: false }
    );
    // Recalculate the map viewport after the location/page layout changes.
    requestAnimationFrame(() => {
        if (climateMap) {
            climateMap.invalidateSize({ pan: false });
            if (baseMapTileLayer) baseMapTileLayer.redraw();
        }
    });
    // Keep the selected urban area centered in the visible map viewport.
    setTimeout(() => {
        if (climateMap && requestId === citySelectionRequestId) {
            climateMap.invalidateSize({ pan: false });
            climateMap.setView([coordinates.latitude, coordinates.longitude], 13, { animate: false });
        }
    }, 250);
    selectedCityMarker = L.marker([
        coordinates.latitude,
        coordinates.longitude
    ])
        .addTo(climateMap)
        .bindPopup(
            `<strong>${escapeHtml(cityName)}</strong><br>` +
            `${escapeHtml(districtName)}, ${escapeHtml(currentStateName)}<br>` +
            (/^https?:\/\//i.test(coordinateSource)
                ? `<a href="${escapeHtml(coordinateSource)}" target="_blank" rel="noopener noreferrer">Coordinate source</a>`
                : `Coordinate source: ${escapeHtml(coordinateSource || "Local urban local body dataset")}`),
            { autoPan: false }
        )
        .openPopup();

    showMapMessage(
        `Location coordinates resolved using ${coordinateSource || "the local dataset"}. ` +
        `Coordinates: ${coordinates.latitude}, ${coordinates.longitude}.`
    );
    renderClimateRiskPanels(
        null,
        locationName,
        "Location verified. Fetching the seven-day weather forecast and model estimates..."
    );
    loadClimateRiskPrediction(
        requestId,
        cityName,
        districtName,
        currentStateName,
        coordinates
    );
}


function hasCompleteDigitalTwinBaseline(baseline) {
    return Boolean(
        baseline &&
        DIGITAL_TWIN_CONTROLS.every(control =>
            baseline[control.feature] !== null &&
            baseline[control.feature] !== undefined &&
            baseline[control.feature] !== "" &&
            Number.isFinite(Number(baseline[control.feature]))
        ) &&
        baseline.elevation_m !== null &&
        baseline.elevation_m !== undefined &&
        Number.isFinite(Number(baseline.elevation_m))
    );
}


// Independent weather fallback for the Digital Twin.
// This requests the extra humidity and elevation fields not shown in Alerts.
async function loadDigitalTwinBaselineFromOpenMeteo(
    stateName,
    districtName,
    cityName,
    coordinates,
    requestId
) {
    const latitude = Number(coordinates && coordinates.latitude);
    const longitude = Number(coordinates && coordinates.longitude);
    if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < 6 || latitude > 38 ||
        longitude < 68 || longitude > 98
    ) {
        throw new Error("Verified India coordinates are required for the Digital Twin baseline.");
    }

    const query = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude),
        daily: "temperature_2m_max,precipitation_sum,wind_speed_10m_max",
        hourly: "relative_humidity_2m",
        forecast_days: "7",
        timezone: "Asia/Kolkata"
    });
    const response = await fetch(
        "https://api.open-meteo.com/v1/forecast?" + query.toString()
    );
    if (!response.ok) {
        throw new Error("Open-Meteo baseline request returned HTTP " + response.status + ".");
    }

    const data = await response.json();
    const daily = data && data.daily ? data.daily : {};
    const dates = Array.isArray(daily.time) ? daily.time : [];
    const hourly = data && data.hourly ? data.hourly : {};
    const hourlyTimes = Array.isArray(hourly.time) ? hourly.time : [];
    const hourlyHumidity = Array.isArray(hourly.relative_humidity_2m)
        ? hourly.relative_humidity_2m
        : [];

    if (
        !dates.length ||
        !hourlyTimes.length ||
        hourlyTimes.length !== hourlyHumidity.length
    ) {
        throw new Error("Open-Meteo did not return complete daily and hourly forecast data.");
    }

    const firstDate = dates[0];
    const firstDayHumidity = [];
    hourlyTimes.forEach((timestamp, index) => {
        const value = hourlyHumidity[index];
        if (
            String(timestamp).split("T", 1)[0] === firstDate &&
            value !== null &&
            value !== undefined &&
            Number.isFinite(Number(value))
        ) {
            firstDayHumidity.push(Number(value));
        }
    });
    if (!firstDayHumidity.length) {
        throw new Error("Open-Meteo did not return humidity values for the first forecast day.");
    }

    const firstValue = values => {
        const value = Array.isArray(values) ? values[0] : null;
        return value === null || value === undefined ? NaN : Number(value);
    };
    const baseline = {
        date: firstDate,
        temperature_2m_max_c: firstValue(daily.temperature_2m_max),
        precipitation_sum_mm: firstValue(daily.precipitation_sum),
        wind_speed_10m_max_kmh: firstValue(daily.wind_speed_10m_max),
        relative_humidity_2m_mean_pct:
            firstDayHumidity.reduce((sum, value) => sum + value, 0) /
            firstDayHumidity.length,
        elevation_m: Number(data.elevation)
    };

    if (!hasCompleteDigitalTwinBaseline(baseline)) {
        throw new Error("Open-Meteo returned incomplete or invalid baseline weather values.");
    }
    if (requestId !== citySelectionRequestId) return null;

    const selection = {
        location: {
            state: stateName,
            district: districtName,
            city: cityName
        },
        coordinates: { latitude, longitude },
        baseline: Object.freeze(baseline),
        locationName: [stateName, districtName, cityName].join(" / ")
    };
    digitalTwinSelection = selection;
    setDigitalTwinBaseline(selection);
    return selection;
}


async function requestClimateRiskPrediction(payload, feature = "climate-map") {
    const response = await fetchProtectedApi(getClimateRiskApiUrl(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    }, feature);

    const contentType = response.headers.get("content-type") || "";
    const rawBody = await response.text();
    let result;
    try {
        if (!rawBody.trim()) throw new Error("The response body was empty.");
        result = JSON.parse(rawBody);
    } catch (error) {
        throw new Error(
            `Climate API returned HTTP ${response.status} with ${contentType || "no Content-Type"}; ` +
            "the response was empty or contained invalid JSON."
        );
    }

    if (!contentType.toLowerCase().includes("application/json")) {
        throw new Error(
            `Climate API returned HTTP ${response.status} with unexpected Content-Type "${contentType || "missing"}".`
        );
    }

    if (!response.ok) {
        const apiMessage =
            result && typeof result.error === "string" ? result.error : "";
        const apiDetail =
            result && typeof result.detail === "string" ? result.detail : "";
        const error = new Error(
            apiDetail
                ? `${apiMessage || "Climate API request failed."} Details: ${apiDetail}`
                : apiMessage ||
                    `Climate API returned HTTP ${response.status} without an error message.`
        );
        error.status = response.status;
        error.rateLimited =
            response.status === 502 &&
            /rate.?limit|rate.?limiting/i.test(apiMessage + " " + apiDetail);
        throw error;
    }

    if (
        !result ||
        typeof result !== "object" ||
        !result.risks ||
        !result.overall ||
        !result.model ||
        !Array.isArray(result.forecast_dates)
    ) {
        throw new Error(
            "Climate API returned JSON, but it did not include the expected risk forecast fields."
        );
    }
    return result;
}


async function fetchClimatePredictionForecast(coordinates) {
    const latitude = Number(coordinates && coordinates.latitude);
    const longitude = Number(coordinates && coordinates.longitude);
    if (
        !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        latitude < 6 || latitude > 38 || longitude < 68 || longitude > 98
    ) {
        throw new Error("Valid India coordinates are required for the weather fallback.");
    }

    const query = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude),
        daily: "temperature_2m_max,precipitation_sum,wind_speed_10m_max",
        hourly: "relative_humidity_2m",
        forecast_days: "7",
        timezone: "Asia/Kolkata"
    });
    const response = await fetch(
        "https://api.open-meteo.com/v1/forecast?" + query.toString()
    );
    if (!response.ok) {
        throw new Error("Browser weather fallback returned HTTP " + response.status + ".");
    }

    const data = await response.json();
    const daily = data && data.daily ? data.daily : {};
    const dates = Array.isArray(daily.time) ? daily.time : [];
    const hourly = data && data.hourly ? data.hourly : {};
    const hourlyTimes = Array.isArray(hourly.time) ? hourly.time : [];
    const hourlyHumidity = Array.isArray(hourly.relative_humidity_2m)
        ? hourly.relative_humidity_2m
        : [];
    const elevation = Number(data && data.elevation);

    const dailyColumns = [
        daily.temperature_2m_max,
        daily.precipitation_sum,
        daily.wind_speed_10m_max
    ];
    if (
        dates.length !== 7 ||
        dailyColumns.some(column => !Array.isArray(column) || column.length !== 7) ||
        hourlyTimes.length === 0 ||
        hourlyTimes.length !== hourlyHumidity.length ||
        !Number.isFinite(elevation)
    ) {
        throw new Error("Browser weather fallback returned incomplete seven-day data.");
    }

    const humidityByDate = {};
    hourlyTimes.forEach((timestamp, index) => {
        const value = hourlyHumidity[index];
        if (value === null || value === undefined || !Number.isFinite(Number(value))) return;
        const date = String(timestamp).split("T", 1)[0];
        if (!humidityByDate[date]) humidityByDate[date] = [];
        humidityByDate[date].push(Number(value));
    });

    return dates.map((date, index) => {
        const humidityValues = humidityByDate[date] || [];
        if (!humidityValues.length) {
            throw new Error("No humidity values were returned for " + date + ".");
        }
        const row = {
            date,
            temperature_2m_max_c: Number(daily.temperature_2m_max[index]),
            relative_humidity_2m_mean_pct:
                humidityValues.reduce((sum, value) => sum + value, 0) /
                humidityValues.length,
            precipitation_sum_mm: Number(daily.precipitation_sum[index]),
            wind_speed_10m_max_kmh: Number(daily.wind_speed_10m_max[index]),
            elevation_m: elevation
        };
        if (Object.keys(row).some(key =>
            key !== "date" && !Number.isFinite(row[key])
        )) {
            throw new Error("Weather fallback contains invalid values for " + date + ".");
        }
        return row;
    });
}


async function loadClimateRiskPrediction(
    requestId,
    cityName,
    districtName,
    stateName,
    coordinates
) {
    try {
        const predictionPayload = {
            city: cityName,
            district: districtName,
            state: stateName,
            latitude: coordinates.latitude,
            longitude: coordinates.longitude
        };
        let result;
        try {
            result = await requestClimateRiskPrediction(predictionPayload);
        } catch (predictionError) {
            if (!predictionError.rateLimited) throw predictionError;
            console.warn(
                "Server weather request was rate-limited; retrying the existing ML model with browser-fetched forecast data."
            );
            const forecast = await fetchClimatePredictionForecast(coordinates);
            result = await requestClimateRiskPrediction({
                ...predictionPayload,
                forecast
            });
        }
        if (
            !result ||
            typeof result !== "object" ||
            !result.risks ||
            !result.overall ||
            !result.model ||
            !Array.isArray(result.forecast_dates)
        ) {
            throw new Error(
                "Climate API returned JSON, but it did not include the expected risk forecast fields."
            );
        }
        if (requestId !== citySelectionRequestId) return;

        const locationName = [stateName, districtName, cityName].join(" / ");
        const baseline = result.baseline_weather
            ? Object.freeze({ ...result.baseline_weather })
            : null;
        if (hasCompleteDigitalTwinBaseline(baseline)) {
            digitalTwinSelection = {
                location: { state: stateName, district: districtName, city: cityName },
                coordinates,
                baseline,
                locationName
            };
            setDigitalTwinBaseline(digitalTwinSelection);
        } else {
            // Digital Twin baseline is optional for the AI prediction panel.
            // A baseline fallback failure must never hide valid model results.
            try {
                await loadDigitalTwinBaselineFromOpenMeteo(
                    stateName,
                    districtName,
                    cityName,
                    coordinates,
                    requestId
                );
            } catch (baselineError) {
                console.error("Digital Twin baseline fallback failed:", baselineError);
                clearDigitalTwinSelection(
                    "AI risk predictions are available, but the Digital Twin baseline could not be loaded: " +
                    (baselineError.message || "weather service unavailable"),
                    locationName
                );
            }
        }
        if (requestId !== citySelectionRequestId) return;
        renderClimateRiskPanels(
            result,
            locationName,
            "Model estimates for the seven-day forecast are ready."
        );

        if (selectedRiskLayer) {
            climateMap.removeLayer(selectedRiskLayer);
        }
        const riskColor = riskColorFor(result.overall.classification);
        selectedRiskLayer = L.circle(
            [coordinates.latitude, coordinates.longitude],
            {
                radius: 12000,
                color: riskColor,
                fillColor: riskColor,
                fillOpacity: 0.18,
                weight: 2
            }
        ).addTo(climateMap);
        selectedRiskLayer.bindTooltip(
            `Overall weather-trigger risk: ${result.overall.risk_percent}% ` +
            `(${result.overall.classification})`
        );
        selectedCityMarker.setPopupContent(
            `<strong>${escapeHtml(cityName)}</strong><br>` +
            `${escapeHtml(districtName)}, ${escapeHtml(stateName)}<br>` +
            `Overall climate risk: ${result.overall.risk_percent}% ` +
            `(${escapeHtml(result.overall.classification)})<br>` +
            `<a href="${escapeHtml(result.data_attribution_url || "https://open-meteo.com/")}" ` +
            'target="_blank" rel="noopener noreferrer">Weather data source</a>'
        );
        if (mapRiskLevel) {
            mapRiskLevel.textContent =
                `${result.overall.risk_percent}% — ${result.overall.classification}`;
        }
        showMapMessage(
            `${result.model.forecast_period} • ${result.data_attribution}`
        );
    } catch (error) {
        if (requestId !== citySelectionRequestId) return;

        console.error("Climate risk prediction failed:", error);
        const errorMessage = error instanceof TypeError
            ? `Could not connect to the Flask climate-risk API at ${getClimateRiskApiUrl()}. ` +
                "Check that the backend is running and accessible."
            : error.message || "Climate risk prediction is unavailable.";
        renderClimateRiskPanels(
            null,
            [stateName, districtName, cityName].join(" / "),
            errorMessage
        );
        try {
            await loadDigitalTwinBaselineFromOpenMeteo(
                stateName,
                districtName,
                cityName,
                coordinates,
                requestId
            );
        } catch (baselineError) {
            console.error("Digital Twin baseline fallback failed:", baselineError);
            clearDigitalTwinSelection(
                `Baseline forecast unavailable: ${errorMessage} Direct Open-Meteo fallback failed: ${baselineError.message || "weather service unavailable"}`,
                [stateName, districtName, cityName].join(" / ")
            );
        }
        if (mapRiskLevel) mapRiskLevel.textContent = "Prediction unavailable";
        showMapMessage(
            "The verified city location is shown, but climate-risk estimates are unavailable. " +
            "Start the backend and train the model; no scores have been fabricated."
        );
    }
}


function renderClimateRiskPanels(result, location, status) {
    updateDashboardRiskSummary(result, location);
    const panels = document.querySelectorAll(".climate-risk-analysis");
    const risks = result
        ? {
            flood: result.risks.flood,
            heatwave: result.risks.heatwave,
            cyclone: result.risks.cyclone,
            overall: {
                name: "Overall Climate Risk",
                risk_percent: result.overall.risk_percent,
                classification: result.overall.classification,
                peak_forecast_date: "Highest hazard proxy score"
            }
        }
        : null;

    panels.forEach(panel => {
        const mapPanel = panel.id === "mapRiskPanel";
        if (!result) {
            panel.innerHTML =
                `<h3>${mapPanel ? "Selected City Risk" : "Selected Location Climate Risk"}</h3>` +
                `<p class="risk-analysis-location">${escapeHtml(location || "No city selected")}</p>` +
                `<p class="risk-empty-state">${escapeHtml(status)}</p>`;
            return;
        }

        const cards = Object.keys(risks).map(key => {
            const risk = risks[key];
            const hasScore =
                risk.risk_percent !== null &&
                Number.isFinite(Number(risk.risk_percent));
            const percentage = hasScore
                ? Math.max(0, Math.min(100, Number(risk.risk_percent)))
                : 0;
            const classification = String(risk.classification || "Unavailable");
            const tone = classification.toLowerCase().replace(/\s+/g, "-");
            return (
                `<article class="risk-score-card risk-${escapeHtml(tone)}">` +
                    `<div class="risk-score-heading">` +
                        `<span>${escapeHtml(risk.name)}</span>` +
                        `<span class="risk-score-value">${hasScore ? `${percentage}%` : "N/A"}</span>` +
                    `</div>` +
                    `<div class="risk-score-meter" role="progressbar" ` +
                        `aria-valuemin="0" aria-valuemax="100" ` +
                        `${hasScore ? `aria-valuenow="${percentage}"` : 'aria-valuetext="Not validated"'} ` +
                        `aria-label="${escapeHtml(risk.name)}">` +
                        `<div class="risk-score-meter-fill" style="width:${percentage}%"></div>` +
                    `</div>` +
                    `<span class="risk-score-classification">${escapeHtml(classification)}</span>` +
                    `<small class="risk-score-date">${escapeHtml(risk.peak_forecast_date || risk.score_scope || "")}</small>` +
                `</article>`
            );
        }).join("");

        const factors = result.factors.map(factor =>
            `<li>${escapeHtml(factor.name)}: ${escapeHtml(factor.value)} ` +
            `${escapeHtml(factor.unit)} (${escapeHtml(factor.date)})</li>`
        ).join("");
        const recommendations = result.recommendations.map(item =>
            `<li>${escapeHtml(item)}</li>`
        ).join("");
        const trainingMetrics = Object.entries(
            result.model.test_metrics || {}
        ).map(([name, metric]) =>
            metric.validated
                ? `${escapeHtml(name)} proxy-label holdout F1: ` +
                    `${Math.round(metric.f1 * 100)}%`
                : `${escapeHtml(name)}: no numeric score; only ` +
                    `${metric.positive_test_samples} positive holdout examples`
        ).join(" • ");

        panel.innerHTML =
            `<div class="panel-header"><div>` +
                `<h3>Seven-Day Climate Risk Analysis</h3>` +
                `<p>${escapeHtml(status)}</p>` +
            `</div></div>` +
            `<p class="risk-analysis-location">${escapeHtml(location)}</p>` +
            `<p class="risk-analysis-status">` +
                `${escapeHtml(result.model.algorithm)} • ` +
                `${escapeHtml(result.model.forecast_period)} • ` +
                `Updated ${escapeHtml(result.generated_at)}` +
            `</p>` +
            `<div class="risk-score-grid">${cards}</div>` +
            `<p class="risk-overall"><strong>Overall:</strong> ` +
                `${result.overall.risk_percent}% — ` +
                `${escapeHtml(result.overall.classification)}. ` +
                `${escapeHtml(result.overall.basis)}` +
            `</p>` +
            `<div class="risk-details-grid">` +
                `<div><h4>Forecast factors</h4><ul class="risk-detail-list">${factors}</ul></div>` +
                `<div><h4>Safety guidance</h4><ul class="risk-detail-list">${recommendations}</ul></div>` +
            `</div>` +
            `<p class="risk-analysis-disclaimer">` +
                `${escapeHtml(result.model.risk_score_interpretation)} ` +
                `Flood is a heavy-rainfall proxy; cyclone is a local wind proxy. ` +
                `Percentages are uncalibrated classifier scores, not calibrated event probabilities or official warnings. ` +
                `Holdout metrics only measure reproduction of the proxy labels. ` +
                `Population density and verified impact labels were unavailable. ` +
                `${escapeHtml(trainingMetrics)}. ` +
                `<a href="https://open-meteo.com/en/terms" target="_blank" rel="noopener noreferrer">` +
                `Open-Meteo attribution and data terms</a>. Consult official IMD and local advisories.` +
            `</p>`;
    });
}

function updateDashboardRiskSummary(result, location) {
    const summaries = [
        {
            risk: result && result.risks.flood,
            score: document.getElementById("dashboardFloodRiskScore"),
            context: document.getElementById("dashboardFloodRiskContext")
        },
        {
            risk: result && result.risks.heatwave,
            score: document.getElementById("dashboardHeatRiskScore"),
            context: document.getElementById("dashboardHeatRiskContext")
        }
    ];

    summaries.forEach(summary => {
        if (!summary.score || !summary.context) return;
        if (!summary.risk) {
            summary.score.textContent = "—";
            summary.score.className = "";
            summary.context.textContent = location
                ? `Waiting for a verified forecast • ${location}`
                : "Select a city for a live forecast";
            return;
        }

        const hasScore =
            summary.risk.risk_percent !== null &&
            Number.isFinite(Number(summary.risk.risk_percent));
        summary.score.textContent = hasScore
            ? `${summary.risk.classification} · ${summary.risk.risk_percent}%`
            : "N/A";
        summary.score.className = {
            Low: "low-text",
            Moderate: "moderate-text",
            High: "warning-text",
            "Very High": "very-high-text"
        }[summary.risk.classification] || "";
        summary.context.textContent =
            `Seven-day model score • ${location || "selected location"}`;
    });
}

const DIGITAL_TWIN_CONTROLS = [
    {
        id: "twinRainfall",
        outputId: "twinRainfallValue",
        feature: "precipitation_sum_mm",
        label: "Rainfall",
        unit: "mm",
        min: 0,
        max: 300
    },
    {
        id: "twinTemperature",
        outputId: "twinTemperatureValue",
        feature: "temperature_2m_max_c",
        label: "Temperature",
        unit: "°C",
        min: 0,
        max: 50
    },
    {
        id: "twinWind",
        outputId: "twinWindValue",
        feature: "wind_speed_10m_max_kmh",
        label: "Wind speed",
        unit: "km/h",
        min: 0,
        max: 150
    },
    {
        id: "twinHumidity",
        outputId: "twinHumidityValue",
        feature: "relative_humidity_2m_mean_pct",
        label: "Relative humidity",
        unit: "%",
        min: 0,
        max: 100
    }
];

function setupDigitalTwinControls() {
    DIGITAL_TWIN_CONTROLS.forEach(control => {
        const input = document.getElementById(control.id);
        const output = document.getElementById(control.outputId);
        if (!input || !output) return;
        input.min = String(control.min);
        input.max = String(control.max);
        input.addEventListener("input", () => {
            output.textContent = `${input.value} ${control.unit}`;
            document.getElementById("twinResults").hidden = true;
            clearDigitalTwinTrainingWarnings();
            clearDigitalTwinComparisonLayers();
            document.getElementById("twinSimulationStatus").textContent =
                "Scenario inputs changed. Run the simulation to refresh model scores.";
        });
    });

    document.getElementById("runTwinSimulation")?.addEventListener(
        "click",
        runDigitalTwinSimulation
    );
    document.getElementById("resetTwinScenario")?.addEventListener(
        "click",
        resetDigitalTwinScenario
    );
}

function clearDigitalTwinSelection(status, locationName) {
    digitalTwinSelection = null;
    digitalTwinSimulationRequestId += 1;
    clearDigitalTwinResults();
    document.getElementById("twinLocation").textContent =
        locationName || "No city selected";
    document.getElementById("twinBaselineStatus").textContent =
        "Baseline is populated from the selected city's seven-day forecast.";
    document.getElementById("twinBaselineDate").textContent =
        "No forecast baseline";
    document.getElementById("twinWeatherReadout").innerHTML =
        `<p>${escapeHtml(status || "Select a city and load its baseline forecast.")}</p>`;
    document.getElementById("twinSimulationStatus").textContent =
        status || "Select a city and load its baseline forecast first.";
    clearDigitalTwinTrainingWarnings();
    clearDigitalTwinComparisonLayers();
    DIGITAL_TWIN_CONTROLS.forEach(control => {
        const input = document.getElementById(control.id);
        const output = document.getElementById(control.outputId);
        if (input) {
            input.disabled = true;
            input.value = "0";
        }
        if (output) output.textContent = `— ${control.unit}`;
    });
    document.getElementById("runTwinSimulation").disabled = true;
    document.getElementById("resetTwinScenario").disabled = true;
}

function setDigitalTwinBaseline(selection) {
    const baseline = selection.baseline;
    const hasBaseline = baseline &&
        DIGITAL_TWIN_CONTROLS.every(control =>
            Number.isFinite(Number(baseline[control.feature]))
        ) &&
        Number.isFinite(Number(baseline.elevation_m));
    document.getElementById("twinLocation").textContent =
        selection.locationName;
    if (!hasBaseline) {
        clearDigitalTwinSelection(
            "The climate API did not return valid baseline forecast weather; " +
            "simulation is unavailable until a forecast succeeds.",
            selection.locationName
        );
        return;
    }

    document.getElementById("twinBaselineStatus").textContent =
        "Observed baseline inputs are forecast values from Open-Meteo; elevation is retained from the forecast grid.";
    document.getElementById("twinBaselineDate").textContent =
        `Forecast baseline • ${baseline.date || "date unavailable"}`;
    document.getElementById("twinWeatherReadout").innerHTML =
        `<div><span>Rainfall</span><strong>${Number(baseline.precipitation_sum_mm)} mm</strong></div>` +
        `<div><span>Temperature</span><strong>${Number(baseline.temperature_2m_max_c)} °C</strong></div>` +
        `<div><span>Wind speed</span><strong>${Number(baseline.wind_speed_10m_max_kmh)} km/h</strong></div>` +
        `<div><span>Relative humidity</span><strong>${Number(baseline.relative_humidity_2m_mean_pct)}%</strong></div>` +
        `<div><span>Elevation (fixed)</span><strong>${Number(baseline.elevation_m)} m</strong></div>`;

    DIGITAL_TWIN_CONTROLS.forEach(control => {
        const input = document.getElementById(control.id);
        const output = document.getElementById(control.outputId);
        input.value = String(Number(baseline[control.feature]));
        input.disabled = false;
        output.textContent = `${input.value} ${control.unit}`;
    });
    clearDigitalTwinTrainingWarnings();
    document.getElementById("twinSimulationStatus").textContent =
        getScenarioRangeIssues(baseline).length
            ? "Forecast baseline restored exactly. Adjust values outside the supported scenario ranges before running."
            : "Scenario reset to the original forecast values. Run the simulation when ready.";
    document.getElementById("runTwinSimulation").disabled = false;
    document.getElementById("resetTwinScenario").disabled = false;
    clearDigitalTwinResults();
}

function resetDigitalTwinScenario() {
    if (!digitalTwinSelection || !digitalTwinSelection.baseline) return;
    digitalTwinSimulationRequestId += 1;
    setDigitalTwinBaseline(digitalTwinSelection);
    clearDigitalTwinComparisonLayers();
    document.getElementById("runTwinSimulation").disabled = false;
}

function clearDigitalTwinResults() {
    document.getElementById("twinResults").hidden = true;
    document.getElementById("twinResultLocation").textContent = "";
    document.getElementById("twinRiskComparisons").replaceChildren();
    document.getElementById("twinWeatherComparison").replaceChildren();
    document.getElementById("twinInterpretation").textContent = "";
}

function getScenarioRangeIssues(values) {
    return DIGITAL_TWIN_CONTROLS.filter(control => {
        const value = Number(values[control.feature]);
        return (
            !Number.isFinite(value) ||
            value < control.min ||
            value > control.max
        );
    });
}

function clearDigitalTwinTrainingWarnings() {
    const warning = document.getElementById("twinTrainingWarnings");
    warning.hidden = true;
    warning.replaceChildren();
}

function renderDigitalTwinTrainingWarnings(warnings) {
    const container = document.getElementById("twinTrainingWarnings");
    container.replaceChildren();
    if (!warnings.length) {
        container.hidden = true;
        return;
    }

    const heading = document.createElement("strong");
    heading.textContent =
        "Training-range warning: these scenario inputs are outside the actual model training data range. Scores may be unreliable.";
    const list = document.createElement("ul");
    warnings.forEach(warning => {
        const item = document.createElement("li");
        item.textContent = warning.message;
        list.append(item);
    });
    container.append(heading, list);
    container.hidden = false;
}

async function runDigitalTwinSimulation() {
    if (!digitalTwinSelection || !digitalTwinSelection.baseline) {
        document.getElementById("twinSimulationStatus").textContent =
            "Simulation unavailable: select a city and load valid forecast baseline data.";
        return;
    }

    const selection = digitalTwinSelection;
    const requestId = ++digitalTwinSimulationRequestId;
    const scenario = {};
    let validationError = "";
    DIGITAL_TWIN_CONTROLS.forEach(control => {
        const input = document.getElementById(control.id);
        const value = input.valueAsNumber;
        if (
            !Number.isFinite(value) ||
            value < control.min ||
            value > control.max
        ) {
            validationError =
                `${control.label} must be between ${control.min} and ` +
                `${control.max} ${control.unit}.`;
            return;
        }
        scenario[control.feature] = value;
    });
    if (validationError) {
        document.getElementById("twinResults").hidden = true;
        clearDigitalTwinTrainingWarnings();
        document.getElementById("twinSimulationStatus").textContent =
            validationError;
        return;
    }
    const button = document.getElementById("runTwinSimulation");
    button.disabled = true;
    DIGITAL_TWIN_CONTROLS.forEach(control => {
        document.getElementById(control.id).disabled = true;
    });
    document.getElementById("twinResults").hidden = true;
    clearDigitalTwinTrainingWarnings();
    clearDigitalTwinComparisonLayers();
    document.getElementById("twinSimulationStatus").textContent =
        "Running baseline and scenario inputs through the existing Random Forest models...";

    try {
        const response = await fetchProtectedApi(getDigitalTwinApiUrl(), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                location: selection.location,
                coordinates: selection.coordinates,
                baseline: selection.baseline,
                scenario
            })
        }, "digital-twin");
        const contentType = response.headers.get("content-type") || "";
        const rawBody = await response.text();
        let result;
        try {
            if (!rawBody.trim()) throw new Error("Empty response body");
            result = JSON.parse(rawBody);
        } catch (error) {
            throw new Error(
                `Simulation API returned HTTP ${response.status} with ` +
                `${contentType || "no Content-Type"} and an empty or invalid JSON body.`
            );
        }
        if (!contentType.toLowerCase().includes("application/json")) {
            throw new Error(
                `Simulation API returned unexpected Content-Type "${contentType}".`
            );
        }
        if (!response.ok) {
            throw new Error(
                result.error || `Simulation API returned HTTP ${response.status}.`
            );
        }
        if (requestId !== digitalTwinSimulationRequestId) return;
        validateDigitalTwinResponse(result, selection, scenario);

        renderDigitalTwinResults(result);
        document.getElementById("twinSimulationStatus").textContent =
            "Simulation complete. Scores are existing-model outputs for the supplied weather inputs.";
        showDigitalTwinComparisonOnMap(result, selection.coordinates);
    } catch (error) {
        if (requestId !== digitalTwinSimulationRequestId) return;
        console.error("Digital Twin simulation failed:", error);
        document.getElementById("twinSimulationStatus").textContent =
            error instanceof TypeError
                ? `Could not connect to ${getDigitalTwinApiUrl()}. Check that Flask is running.`
                : error.message || "Digital Twin simulation failed.";
        document.getElementById("twinResults").hidden = true;
    } finally {
        if (requestId === digitalTwinSimulationRequestId && digitalTwinSelection) {
            button.disabled = false;
            DIGITAL_TWIN_CONTROLS.forEach(control => {
                document.getElementById(control.id).disabled = false;
            });
        }
    }
}

function validateDigitalTwinResponse(result, selection, scenario) {
    const closeEnough = (left, right) =>
        Number.isFinite(Number(left)) &&
        Number.isFinite(Number(right)) &&
        Math.abs(Number(left) - Number(right)) < 0.000001;
    if (
        !result ||
        typeof result !== "object" ||
        !result.location ||
        !result.baseline ||
        !result.scenario ||
        !result.comparison ||
        !result.training_feature_ranges ||
        !result.model ||
        typeof result.score_type !== "string" ||
        typeof result.interpretation !== "string" ||
        !Array.isArray(result.training_range_warnings)
    ) {
        throw new Error(
            "Simulation API response is missing required model, baseline, scenario or training-range fields."
        );
    }

    const trainingFeatures = [
        ...DIGITAL_TWIN_CONTROLS.map(control => control.feature),
        "elevation_m"
    ];
    const warningByFeature = new Map(
        result.training_range_warnings.map(warning => [
            warning && warning.feature,
            warning
        ])
    );
    trainingFeatures.forEach(feature => {
        const range = result.training_feature_ranges[feature];
        if (
            !range ||
            !Number.isFinite(Number(range.min)) ||
            !Number.isFinite(Number(range.max)) ||
            Number(range.min) > Number(range.max) ||
            typeof range.unit !== "string"
        ) {
            throw new Error(
                `Simulation API returned an invalid training range for ${feature}.`
            );
        }
        const value = Number(
            feature === "elevation_m"
                ? selection.baseline.elevation_m
                : scenario[feature]
        );
        const outOfRange = value < Number(range.min) ||
            value > Number(range.max);
        const warning = warningByFeature.get(feature);
        if (
            (outOfRange && (!warning || typeof warning.message !== "string")) ||
            (!outOfRange && warning)
        ) {
            throw new Error(
                `Simulation API returned an inconsistent training-range warning for ${feature}.`
            );
        }
    });

    DIGITAL_TWIN_CONTROLS.forEach(control => {
        if (
            !closeEnough(
                result.baseline[control.feature],
                selection.baseline[control.feature]
            ) ||
            !closeEnough(
                result.scenario[control.feature],
                scenario[control.feature]
            )
        ) {
            throw new Error(
                `Simulation API changed the submitted ${control.label.toLowerCase()} inputs.`
            );
        }
    });
    if (
        !closeEnough(result.baseline.elevation_m, selection.baseline.elevation_m) ||
        !closeEnough(result.scenario.elevation_m, selection.baseline.elevation_m)
    ) {
        throw new Error(
            "Simulation API changed the fixed baseline elevation."
        );
    }

    ["flood", "heatwave", "cyclone"].forEach(hazard => {
        const comparison = result.comparison[hazard];
        if (!comparison || !comparison.baseline || !comparison.scenario) {
            throw new Error(
                `Simulation API response is missing ${hazard} predictions.`
            );
        }
        [comparison.baseline, comparison.scenario].forEach(risk => {
            if (
                typeof risk.classification !== "string" ||
                !(
                    risk.risk_percent === null ||
                    (
                        Number.isFinite(Number(risk.risk_percent)) &&
                        Number(risk.risk_percent) >= 0 &&
                        Number(risk.risk_percent) <= 100
                    )
                )
            ) {
                throw new Error(
                    `Simulation API returned an invalid ${hazard} prediction.`
                );
            }
        });
        if (
            comparison.baseline.risk_percent === null ||
            comparison.scenario.risk_percent === null
        ) {
            if (
                comparison.score_change !== null ||
                comparison.change !== "Not validated"
            ) {
                throw new Error(
                    `Simulation API returned inconsistent ${hazard} validation status.`
                );
            }
            return;
        }

        const expectedDelta = Math.round((
            Number(comparison.scenario.risk_percent) -
            Number(comparison.baseline.risk_percent)
        ) * 100) / 100;
        const expectedChange = expectedDelta > 0
            ? "Increased"
            : expectedDelta < 0
                ? "Decreased"
                : "Unchanged";
        if (
            !closeEnough(comparison.score_change, expectedDelta) ||
            comparison.change !== expectedChange
        ) {
            throw new Error(
                `Simulation API returned an inconsistent ${hazard} score comparison.`
            );
        }
    });
}

function renderDigitalTwinResults(result) {
    const resultLocation = [
        result.location.state,
        result.location.district,
        result.location.city
    ].join(" / ");
    document.getElementById("twinResultLocation").textContent = resultLocation;
    document.getElementById("twinRiskComparisons").innerHTML =
        Object.entries(result.comparison).map(([hazard, comparison]) => {
            const baseline = comparison.baseline;
            const scenario = comparison.scenario;
            const valid = baseline.risk_percent !== null &&
                scenario.risk_percent !== null;
            const changeClass = comparison.change.toLowerCase();
            const deltaText = valid
                ? `${comparison.score_change > 0 ? "+" : ""}${comparison.score_change} percentage points`
                : "Not validated";
            return (
                `<article class="twin-risk-card twin-change-${escapeHtml(changeClass)}">` +
                    `<h4>${escapeHtml(baseline.name)}</h4>` +
                    `<div class="twin-score-pair">` +
                        `<div><span>Baseline</span><strong>${valid ? `${baseline.risk_percent}%` : "N/A"}</strong><small>${escapeHtml(baseline.classification)}</small></div>` +
                        `<div><span>Scenario</span><strong>${valid ? `${scenario.risk_percent}%` : "N/A"}</strong><small>${escapeHtml(scenario.classification)}</small></div>` +
                    `</div>` +
                    `<p class="twin-score-delta">${escapeHtml(comparison.change)} · ${escapeHtml(deltaText)}</p>` +
                `</article>`
            );
        }).join("");

    document.getElementById("twinWeatherComparison").innerHTML =
        DIGITAL_TWIN_CONTROLS.map(control =>
            `<div class="twin-weather-row">` +
                `<span>${escapeHtml(control.label)}</span>` +
                `<strong>${formatTwinValue(result.baseline[control.feature], control.unit)}</strong>` +
                `<span aria-hidden="true">→</span>` +
                `<strong>${formatTwinValue(result.scenario[control.feature], control.unit)}</strong>` +
            `</div>`
        ).join("") +
        `<div class="twin-weather-row twin-elevation-row">` +
            `<span>Elevation (fixed)</span>` +
            `<strong>${formatTwinValue(result.baseline.elevation_m, "m")}</strong>` +
            `<span aria-hidden="true">→</span>` +
            `<strong>${formatTwinValue(result.scenario.elevation_m, "m")}</strong>` +
        `</div>`;
    document.getElementById("twinInterpretation").textContent =
        `${result.score_type} ${result.model}. ${result.interpretation}`;
    renderDigitalTwinTrainingWarnings(result.training_range_warnings);
    document.getElementById("twinResults").hidden = false;
}

function formatTwinValue(value, unit) {
    return `${Number(value).toLocaleString(undefined, {
        maximumFractionDigits: 2
    })} ${unit}`;
}

function showDigitalTwinComparisonOnMap(result, coordinates) {
    if (!climateMap) return;
    clearDigitalTwinComparisonLayers();
    if (selectedRiskLayer) climateMap.removeLayer(selectedRiskLayer);
    selectedRiskLayer = null;

    const validatedScores = ["flood", "heatwave"]
        .map(hazard => result.comparison[hazard].scenario.risk_percent)
        .filter(score => score !== null);
    const peakScore = validatedScores.length
        ? Math.max(...validatedScores)
        : null;
    const scenarioColor = peakScore === null
        ? "#8294a9"
        : riskColorFor(classifyTwinRisk(peakScore));
    const center = [coordinates.latitude, coordinates.longitude];
    digitalTwinBaselineLayer = L.circle(center, {
        radius: 18000,
        color: "#22c5e8",
        fillColor: "#22c5e8",
        fillOpacity: 0.06,
        weight: 3
    }).addTo(climateMap);
    digitalTwinBaselineLayer.bindTooltip(
        `Baseline model scores: Flood ${formatTwinScore(result.comparison.flood.baseline)}; ` +
        `Heat ${formatTwinScore(result.comparison.heatwave.baseline)}`
    );
    digitalTwinScenarioLayer = L.circle(center, {
        radius: 9000,
        color: scenarioColor,
        fillColor: scenarioColor,
        fillOpacity: 0.2,
        weight: 3,
        dashArray: "6 5"
    }).addTo(climateMap);
    digitalTwinScenarioLayer.bindTooltip(
        `Scenario model scores: Flood ${formatTwinScore(result.comparison.flood.scenario)}; ` +
        `Heat ${formatTwinScore(result.comparison.heatwave.scenario)}`
    );
}

function formatTwinScore(risk) {
    return risk.risk_percent === null
        ? "Not validated"
        : `${risk.risk_percent}% ${risk.classification}`;
}

function classifyTwinRisk(score) {
    if (score < 25) return "Low";
    if (score < 50) return "Moderate";
    if (score < 75) return "High";
    return "Very High";
}

function clearDigitalTwinComparisonLayers() {
    if (climateMap && digitalTwinBaselineLayer) {
        climateMap.removeLayer(digitalTwinBaselineLayer);
    }
    if (climateMap && digitalTwinScenarioLayer) {
        climateMap.removeLayer(digitalTwinScenarioLayer);
    }
    digitalTwinBaselineLayer = null;
    digitalTwinScenarioLayer = null;
}

function riskColorFor(classification) {
    return {
        "Low": "#29c99a",
        "Moderate": "#e8c45b",
        "High": "#f39a48",
        "Very High": "#ed6262"
    }[classification] || "#22c5e8";
}


function getValidCoordinates(latitude, longitude) {
    if (
        latitude === undefined ||
        longitude === undefined ||
        latitude === null ||
        longitude === null ||
        latitude === "" ||
        longitude === ""
    ) {
        return null;
    }

    const lat = Number(latitude);
    const lon = Number(longitude);
    if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        lat < -90 ||
        lat > 90 ||
        lon < -180 ||
        lon > 180
    ) {
        return null;
    }

    return { latitude: lat, longitude: lon };
}


function getGeocodingCache() {
    try {
        const cache = JSON.parse(
            localStorage.getItem(GEOCODING_CACHE_KEY) || "{}"
        );
        return cache && typeof cache === "object" ? cache : {};
    } catch (error) {
        console.warn("Could not read the city geocoding cache:", error);
        return {};
    }
}


function getGeocodingCacheKey(cityName, districtName, stateName, cityCode) {
    return [
        cityCode,
        normalizeAdministrativeName(cityName),
        normalizeAdministrativeName(districtName),
        normalizeAdministrativeName(stateName)
    ].join("|");
}


function getVerifiedCachedCoordinates(cacheKey) {
    const cached = getGeocodingCache()[cacheKey];
    if (!cached || !cached.sourceUrl) return null;

    const coordinates = getValidCoordinates(cached.latitude, cached.longitude);
    return coordinates ? { ...coordinates, sourceUrl: cached.sourceUrl } : null;
}


function cacheVerifiedCoordinates(cacheKey, result) {
    const cache = getGeocodingCache();
    cache[cacheKey] = result;
    try {
        localStorage.setItem(GEOCODING_CACHE_KEY, JSON.stringify(cache));
    } catch (error) {
        console.warn("Could not persist the city geocoding cache:", error);
    }
}


function matchesAdministrativeName(actual, expected) {
    const actualName = normalizeAdministrativeName(actual);
    const expectedName = normalizeAdministrativeName(expected);
    return actualName === expectedName ||
        actualName === expectedName + "city" ||
        actualName === expectedName + "district" ||
        actualName === expectedName + "taluk" ||
        actualName === expectedName + "tehsil";
}


function isMatchingGeocodingResult(result, cityName, districtName, stateName) {
    const address = result.address || {};
    const stateMatches = [
        address.state,
        address.state_district,
        address.county
    ].some(value => matchesAdministrativeName(value, stateName));
    const districtMatches = [
        address.state_district,
        address.county,
        address.district,
        address.city_district
    ].some(value => matchesAdministrativeName(value, districtName));

    const searchableCityName = stripUrbanBodyType(cityName);
    return [
        normalizeAdministrativeName(cityName),
        normalizeAdministrativeName(searchableCityName)
    ].includes(normalizeAdministrativeName(result.name)) &&
        stateMatches &&
        districtMatches &&
        getValidCoordinates(result.lat, result.lon) !== null &&
        result.osm_type &&
        result.osm_id;
}

function stripUrbanBodyType(cityName) {
    const types = [
        "Town Municipal Council",
        "City Municipal Council",
        "Municipal Corporation",
        "Municipal Committee",
        "Municipal Council",
        "Municipal Board",
        "Nagar Panchayat",
        "Town Panchayat",
        "Notified Area Council",
        "Notified Area Committee",
        "City Corporation",
        "Town Committee",
        "Town Council",
        "Municipality"
    ];
    let placeName = cityName.trim();
    for (const type of types) {
        const pattern = new RegExp(
            `(?:^\\s*${type}\\s+|\\s+${type}\\s*$)`,
            "i"
        );
        placeName = placeName.replace(pattern, " ").trim();
    }
    return placeName || cityName;
}


function fetchNominatim(url) {
    const request = geocodingQueue.then(async () => {
        const delay = Math.max(
            0,
            GEOCODING_MIN_INTERVAL_MS - (Date.now() - lastGeocodingRequestAt)
        );

        if (delay) {
            await new Promise(resolve => setTimeout(resolve, delay));
        }

        lastGeocodingRequestAt = Date.now();

        const requestUrl = new URL(url, window.location.href);
        const apiUrl = new URL(getGeocodingApiUrl(), window.location.href);

        const isApiRequest =
            requestUrl.origin === apiUrl.origin &&
            requestUrl.pathname === apiUrl.pathname;

        console.log("Geocode URL:", requestUrl.href);
        console.log("API URL:", apiUrl.href);
        console.log("Same API endpoint:", isApiRequest);

        const response = await fetch(requestUrl, {
            headers: { Accept: "application/json" },
            credentials: isApiRequest ? "include" : "omit"
        });

        if (!response.ok) {
            const errorText = await response.text();
            console.error("[Geocoding] Server response:", response.status, errorText);
            throw new Error(`OpenStreetMap lookup failed (${response.status})`);
        }

        return response.json();
    });

    geocodingQueue = request.catch(() => {});
    return request;
}


function setupGeocodingEndpointSetting() {
    const input = document.getElementById("geocodingEndpoint");
    const saveButton = document.getElementById("saveGeocodingEndpoint");
    if (!input || !saveButton) return;

    input.value = getGeocodingEndpoint();

    saveButton.addEventListener("click", () => {
        let endpoint;
        try {
            endpoint = new URL(input.value.trim());
        } catch (error) {
            showMapMessage("Enter a valid geocoding service URL.");
            return;
        }

        const isLocalDevelopmentHost =
            endpoint.hostname === "localhost" ||
            endpoint.hostname === "127.0.0.1";
        if (
            endpoint.protocol !== "https:" &&
            !(isLocalDevelopmentHost && endpoint.protocol === "http:")
        ) {
            showMapMessage("The geocoding service URL must use HTTPS.");
            return;
        }

        try {
            localStorage.setItem(
                GEOCODING_ENDPOINT_KEY,
                endpoint.toString().replace(/\/+$/, "")
            );
            showMapMessage(
                "Geocoding service saved. New lookups will use this endpoint; " +
                "verified cached coordinates are retained."
            );
        } catch (error) {
            console.error("Could not save the geocoding service:", error);
            showMapMessage(
                "The geocoding service could not be saved in this browser."
            );
        }
    });
}

function getGeocodingEndpoint() {
    try {
        return localStorage.getItem(GEOCODING_ENDPOINT_KEY) ||
            NOMINATIM_SEARCH_URL;
    } catch (error) {
        console.warn("Could not read the configured geocoding service:", error);
        return NOMINATIM_SEARCH_URL;
    }
}




async function geocodeUrbanLocalBody(cityName, districtName, stateName, cityCode) {
    const cacheKey = getGeocodingCacheKey(
        cityName,
        districtName,
        stateName,
        cityCode
    );

    const cached = getVerifiedCachedCoordinates(cacheKey);
    if (cached) return cached;

    const query = new URLSearchParams({
        city: stripUrbanBodyType(cityName),
        county: districtName,
        state: stateName,
        country: "India",
        format: "jsonv2",
        addressdetails: "1",
        limit: "5"
    });

    const endpoint = getGeocodingEndpoint();

    const usesPublicNominatim =
        new URL(endpoint).origin === new URL(NOMINATIM_SEARCH_URL).origin &&
        new URL(endpoint).pathname === new URL(NOMINATIM_SEARCH_URL).pathname;

    const lookupUrl = usesPublicNominatim
        ? `${getGeocodingApiUrl()}?${query.toString()}`
        : `${endpoint}?${query.toString()}`;

    const results = await fetchNominatim(lookupUrl);

    if (!Array.isArray(results)) {
        throw new Error("OpenStreetMap returned an invalid geocoding response");
    }

    const match = results.find(result =>
        isMatchingGeocodingResult(result, cityName, districtName, stateName)
    );

    if (!match) return null;

    const { latitude, longitude } = getValidCoordinates(match.lat, match.lon);

    const result = {
        latitude,
        longitude,
        sourceUrl: `https://www.openstreetmap.org/${match.osm_type}/${match.osm_id}`,
        cachedAt: new Date().toISOString()
    };

    cacheVerifiedCoordinates(cacheKey, result);
    return result;
}




function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}


function clearSelectedCityMarker() {
    if (selectedCityMarker && climateMap) {
        climateMap.removeLayer(selectedCityMarker);
    }
    selectedCityMarker = null;
    if (selectedRiskLayer && climateMap) {
        climateMap.removeLayer(selectedRiskLayer);
    }
    selectedRiskLayer = null;
}

function clearSelectedDistrictLayer() {
    if (selectedDistrictLayer && climateMap) {
        climateMap.removeLayer(selectedDistrictLayer);
    }
    selectedDistrictLayer = null;
}


// Reset dependent dropdowns

function resetSelect(element, placeholder) {
    if (!element) return;

    element.innerHTML = `<option value="">${placeholder}</option>`;
    element.disabled = true;
}


// Location information panel

function updateLocationInfo(location, status) {
    if (selectedLocation) {
        selectedLocation.textContent = location;
    }

    if (mapRiskLevel) {
        mapRiskLevel.textContent = status;
    }

    if (mapWeatherInfo) {
        mapWeatherInfo.textContent =
            "Hazard overlays are illustrative until connected to verified climate data.";
    }
}

function showMapMessage(message) {
    if (mapWeatherInfo) mapWeatherInfo.textContent = message;
}


// 5. HAZARD LAYERS

function setupHazardLayers() {
    const hazardSettings = [
        { id: "floodLayer", name: "Flood", color: "#268cff" },
        { id: "heatLayer", name: "Heatwave", color: "#ff7043" },
        { id: "cycloneLayer", name: "Cyclone", color: "#b47cff" },
        { id: "rainLayer", name: "Rainfall", color: "#27c5e8" }
    ];

    hazardSettings.forEach(hazard => {
        const checkbox = document.getElementById(hazard.id);
        if (!checkbox) return;

        checkbox.addEventListener("change", function() {
            if (this.checked) {
                showHazardOverlay(hazard);
            } else {
                removeHazardOverlay(hazard.id);
            }
        });
    });
}


// Demonstration overlays - not live hazard observations

function showHazardOverlay(hazard) {
    removeHazardOverlay(hazard.id);

    const center = climateMap.getCenter();

    const overlay = L.circle(center, {
        radius: hazard.id === "cycloneLayer" ? 50000 : 25000,
        color: hazard.color,
        fillColor: hazard.color,
        fillOpacity: 0.18,
        weight: 2
    }).addTo(climateMap);

    overlay.bindPopup(
        hazard.name + " demonstration overlay. " +
        "Connect verified climate data for real risk visualization."
    );

    hazardLayers[hazard.id] = overlay;
}

function removeHazardOverlay(id) {
    if (hazardLayers[id]) {
        climateMap.removeLayer(hazardLayers[id]);
        delete hazardLayers[id];
    }
}


setupDigitalTwinControls();


// 6. INITIAL PAGE

openPage("account");


// 7. CONSOLE MESSAGE

console.log("ClimateRisk AI Frontend Loaded Successfully!");
console.log("Dashboard, navigation and map modules initialized.");

// =====================================
// VULNERABILITY ANALYSIS MODULE
// =====================================

const vulnerabilityButton = document.getElementById(
    "runVulnerabilityAnalysis"
);

if (vulnerabilityButton) {
    vulnerabilityButton.addEventListener(
        "click",
        runVulnerabilityAnalysis
    );
}

async function runVulnerabilityAnalysis() {
    const status = document.getElementById("vulnerabilityStatus");
    const location = document.getElementById("vulnerabilityLocation");
    const summary = document.getElementById("vulnerabilitySummary");
    const recommendations = document.getElementById(
        "vulnerabilityRecommendations"
    );

    const citySelectElement = document.getElementById("citySelect");
    const districtSelectElement = document.getElementById("districtSelect");

    const option = citySelectElement?.options[
        citySelectElement.selectedIndex
    ];

    if (!option || !option.value) {
        status.textContent =
            "Please select a State, District and City first.";
        return;
    }

    const cityName = option.dataset.cityName || option.textContent;

    const districtName =
        option.dataset.districtName ||
        districtSelectElement.options[
            districtSelectElement.selectedIndex
        ]?.dataset.mapName ||
        districtSelectElement.value;

    const stateName = currentStateName;

    location.textContent =
        `${stateName} / ${districtName} / ${cityName}`;

    status.textContent = "Analyzing climate hazard exposure...";
    vulnerabilityButton.disabled = true;

    try {
        // Reuse verified city coordinates where available.
        let coordinates = getValidCoordinates(
            option.dataset.lat,
            option.dataset.lon
        );

        // Verify coordinates if they are not stored in the city option.
        if (!coordinates) {
            status.textContent = "Verifying city coordinates...";

            const geoResult = await geocodeUrbanLocalBody(
                cityName,
                districtName,
                stateName,
                option.value
            );

            if (!geoResult) {
                throw new Error(
                    "Could not verify this city's coordinates."
                );
            }

            coordinates = {
                latitude: geoResult.latitude,
                longitude: geoResult.longitude
            };

            option.dataset.lat = String(geoResult.latitude);
            option.dataset.lon = String(geoResult.longitude);
        }

        status.textContent = "Fetching climate risk forecast...";

        // Request the existing Flask climate-risk API directly.
        const response = await fetchProtectedApi(getClimateRiskApiUrl(), {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                city: cityName,
                district: districtName,
                state: stateName,
                latitude: coordinates.latitude,
                longitude: coordinates.longitude
            })
        }, "vulnerability");

        const result = await response.json();

        if (!response.ok) {
            throw new Error(
                result.error || `Climate API error: ${response.status}`
            );
        }

        if (!result.risks || !result.overall) {
            throw new Error(
                "The climate API response is missing risk information."
            );
        }
       
        const locationKey = [stateName, districtName, cityName]
            .map(value => String(value || "").trim().toLowerCase())
            .join("|");

       document.dispatchEvent(new CustomEvent("climateRiskAlertsUpdated", {
           detail: {
               source: "live-alert-refresh",
               result: result,
               locationLabel: locationLabel,
               locationKey: locationKey,
               latitude: coordinates.latitude,
               longitude: coordinates.longitude
           }
        }));


        // Display individual hazard exposure scores.
        function showExposure(elementId, risk) {
            const element = document.getElementById(elementId);

            if (!element) return;

            if (
                !risk ||
                risk.risk_percent === null ||
                risk.risk_percent === undefined ||
                !Number.isFinite(Number(risk.risk_percent))
            ) {
                element.textContent = "N/A";
                return;
            }

            element.textContent =
                `${Number(risk.risk_percent).toFixed(2)}% — ` +
                `${risk.classification || "Unclassified"}`;
        }

        showExposure("vulnerabilityFlood", result.risks.flood);
        showExposure("vulnerabilityHeat", result.risks.heatwave);
        showExposure("vulnerabilityCyclone", result.risks.cyclone);

        showExposure("vulnerabilityOverall", result.overall);

        summary.textContent =
            `Seven-day forecast analysis for ${cityName}. ` +
            `Overall exposure: ${result.overall.risk_percent}% ` +
            `(${result.overall.classification}). ` +
            `${result.model?.forecast_period || ""}`;

        // Display backend-generated safety recommendations.
        recommendations.replaceChildren();

        const items = Array.isArray(result.recommendations)
            ? result.recommendations
            : [];

        if (items.length > 0) {
            const list = document.createElement("ul");

            items.forEach(item => {
                const li = document.createElement("li");

                li.textContent =
                    typeof item === "string"
                        ? item
                        : item.message || item.recommendation ||
                          JSON.stringify(item);

                list.appendChild(li);
            });

            recommendations.appendChild(list);
        } else {
            recommendations.textContent =
                "No additional recommendations were returned by the API.";
        }

        status.textContent =
            "Vulnerability exposure analysis completed successfully.";

    } catch (error) {
        console.error("Vulnerability Analysis Error:", error);

        status.textContent =
            error.message || "Unable to complete vulnerability analysis.";

    } finally {
        vulnerabilityButton.disabled = false;
    }
}

// =====================================

// =====================================
// 8. ALERTS & WARNINGS MODULE
// =====================================

async function geocodeAlertsLocation(cityName, districtName, stateName) {
    const normalize = value => String(value || "")
        .toLocaleLowerCase("en-IN")
        .replace(/\b(district|city|municipality|municipal|corporation|town)\b/g, "")
        .replace(/&/g, "and")
        .replace(/[^a-z0-9]/g, "");

    const targetCity = normalize(stripUrbanBodyType(cityName));
    const targetDistrict = normalize(districtName);
    const targetState = normalize(stateName);

    if (!targetCity || !targetDistrict || !targetState) return null;

    const editDistance = (a, b) => {
        const row = Array.from({ length: b.length + 1 }, (_, i) => i);
        for (let i = 1; i <= a.length; i++) {
            let diagonal = row[0];
            row[0] = i;
            for (let j = 1; j <= b.length; j++) {
                const above = row[j];
                row[j] = Math.min(
                    row[j] + 1,
                    row[j - 1] + 1,
                    diagonal + (a[i - 1] === b[j - 1] ? 0 : 1)
                );
                diagonal = above;
            }
        }
        return row[b.length];
    };

    async function searchOpenMeteo(name) {
        const params = new URLSearchParams({
            name,
            count: "100",
            language: "en",
            format: "json"
        });
        const response = await fetch(
            `https://geocoding-api.open-meteo.com/v1/search?${params}`
        );
        if (!response.ok) {
            throw new Error("Open-Meteo geocoding failed: " + response.status);
        }
        const data = await response.json();
        return Array.isArray(data.results) ? data.results : [];
    }

    const isIndiaAndState = item =>
        String(item.country_code || "").toUpperCase() === "IN" &&
        normalize(item.admin1) === targetState;

    // First resolve the selected city/town within the selected state.
    // District is used to disambiguate places with the same name.
    try {
        const cityResults = await searchOpenMeteo(stripUrbanBodyType(cityName));
        const stateResults = cityResults.filter(isIndiaAndState);

        const exactMatches = stateResults.filter(
            item => normalize(item.name) === targetCity
        );
        const candidateMatches = exactMatches.length
            ? exactMatches
            : stateResults.filter(item =>
                editDistance(normalize(item.name), targetCity) <= 1
            );

        const districtMatches = candidateMatches.filter(
            item => normalize(item.admin2) === targetDistrict
        );

        let selected = null;
        if (districtMatches.length === 1) {
            selected = districtMatches[0];
        } else if (districtMatches.length > 1) {
            selected = null;
        } else if (candidateMatches.length === 1) {
            selected = candidateMatches[0];
        }

        if (selected) {
            const coordinates = getValidCoordinates(
                selected.latitude,
                selected.longitude
            );
            if (coordinates) {
                return {
                    ...coordinates,
                    precision: "city",
                    resolvedName: selected.name,
                    sourceUrl: "https://open-meteo.com/",
                    sourceName: "Open-Meteo Geocoding API",
                    cachedAt: new Date().toISOString()
                };
            }
        }
    } catch (error) {
        console.warn("[Alerts] City geocoding lookup failed:", error);
    }

    // If the provider does not list this city/town, use the selected
    // district's own matched coordinates as a clearly-labelled fallback.
    // Never silently present district-centre data as exact city coordinates.
    try {
        const districtResults = await searchOpenMeteo(districtName);
        const districtMatches = districtResults.filter(item =>
            isIndiaAndState(item) &&
            normalize(item.name) === targetDistrict
        );

        if (districtMatches.length === 1) {
            const coordinates = getValidCoordinates(
                districtMatches[0].latitude,
                districtMatches[0].longitude
            );
            if (coordinates) {
                return {
                    ...coordinates,
                    precision: "district",
                    resolvedName: districtMatches[0].name,
                    sourceUrl: "https://open-meteo.com/",
                    sourceName: "Open-Meteo Geocoding API (district fallback)",
                    cachedAt: new Date().toISOString()
                };
            }
        }
    } catch (error) {
        console.warn("[Alerts] District fallback geocoding failed:", error);
    }

    console.warn("[Alerts] No safe city or district coordinates found:", {
        cityName, districtName, stateName
    });
    return null;
}

const refreshAlertsButton = document.getElementById("refreshAlerts");

if (refreshAlertsButton) {
    refreshAlertsButton.addEventListener("click", async function () {
        const status = document.getElementById("alertStatus");
        const locationText = document.getElementById("alertLocation");
        const summary = document.getElementById("alertSummary");
        const alertList = document.getElementById("alertList");
        const safety = document.getElementById("alertSafetyMeasures");

        refreshAlertsButton.disabled = true;
        status.textContent = "Fetching latest climate risk estimates...";

        try {
            const city = document.getElementById("citySelect");
            const district = document.getElementById("districtSelect");

            if (!city || !city.value) {
                throw new Error("Please select a city from Climate Risk Map first.");
            }

            const selectedCity = city.options[city.selectedIndex];
            const cityName = selectedCity.dataset.cityName || selectedCity.text;

            const selectedDistrict = district?.options[district.selectedIndex];
            const districtName =
                selectedDistrict?.dataset.mapName || selectedDistrict?.text || "";

            const stateName = currentStateName || "";

            let coordinates = getValidCoordinates(
                selectedCity.dataset.lat,
                selectedCity.dataset.lon
            );

            
if (!coordinates) {
    try {
        coordinates = await geocodeUrbanLocalBody(
            cityName,
            districtName,
            stateName,
            city.value
        );
    } catch (error) {
        console.warn(
            "Primary geocoding failed. Trying Alerts backup.",
            error
        );
    }
}

let coordinatePrecision = coordinates ? "city" : "unknown";
let coordinateResolvedName = cityName;

if (!coordinates) {
    console.info("[Alerts] Primary geocoding unavailable; trying Open-Meteo:", {
        cityName, districtName, stateName
    });
    coordinates = await geocodeAlertsLocation(
        cityName,
        districtName,
        stateName
    );
    if (coordinates) {
        coordinatePrecision = coordinates.precision || "city";
        coordinateResolvedName = coordinates.resolvedName || cityName;
    }
}


            if (!coordinates) {
                throw new Error("Could not find coordinates for the selected city.");
            }

           
            const locationLabel =
                `${stateName} / ${districtName} / ${cityName}`;

            locationText.textContent = locationLabel;


            console.info("[Alerts] Requesting climate-risk API:", {
                location: locationLabel,
                coordinates,
                endpoint: getClimateRiskApiUrl()
            });

            const predictionPayload = {
                city: cityName,
                district: districtName,
                state: stateName,
                latitude: coordinates.latitude,
                longitude: coordinates.longitude
            };
            let result;
            try {
                result = await requestClimateRiskPrediction(
                    predictionPayload,
                    "alerts"
                );
            } catch (predictionError) {
                if (!predictionError.rateLimited) throw predictionError;
                console.warn(
                    "[Alerts] Backend forecast was rate-limited; retrying the existing ML model with browser-fetched Open-Meteo data."
                );
                const forecast = await fetchClimatePredictionForecast(coordinates);
                result = await requestClimateRiskPrediction(
                    { ...predictionPayload, forecast },
                    "alerts"
                );
            }

            if (!result.risks || !result.overall) {
                throw new Error("Invalid climate risk data received.");
            }

            // Send the result ONLY from the real Alerts refresh action.
            const locationKey = [stateName, districtName, cityName]
                .map(value => String(value || "").trim().toLocaleLowerCase("en-IN"))
                .join("|");

            console.info("[Alerts] Climate-risk result received:", {
                location: `${stateName} / ${districtName} / ${cityName}`,
                coordinates
            });

            document.dispatchEvent(new CustomEvent("climateRiskAlertsUpdated", {
                detail: {
                    source: "live-alert-refresh",
                    result: result,
                    locationLabel: `${stateName} / ${districtName} / ${cityName}`,
                    locationKey: locationKey,
                    latitude: coordinates.latitude,
                    longitude: coordinates.longitude,
                    coordinatePrecision,
                    coordinateResolvedName
                }
            }));

            const hazards = [
                { name: "Flood", data: result.risks.flood },
                { name: "Heatwave", data: result.risks.heatwave },
                { name: "Cyclone", data: result.risks.cyclone }
            ];

            const activeAlerts = hazards.filter(item =>
                item.data &&
                Number.isFinite(Number(item.data.risk_percent)) &&
                Number(item.data.risk_percent) >= 25
            );

            const overallScore = Number(result.overall.risk_percent);
            const overallLevel = result.overall.classification || "Unavailable";

            summary.innerHTML = `
                <h3>${overallScore.toFixed(2)}% — ${overallLevel}</h3>
                <p>Overall forecast-based climate exposure for the selected location.</p>
                <p>${activeAlerts.length} hazard alert(s) require attention.</p>
            `;

            if (activeAlerts.length === 0) {
                alertList.innerHTML = `
                    <p>No elevated hazard scores detected in the latest forecast analysis.</p>
                    <p>Continue monitoring weather conditions and official advisories.</p>
                `;
            } else {
                alertList.innerHTML = activeAlerts.map(item => {
                    const score = Number(item.data.risk_percent);
                    const level = item.data.classification || "Elevated";

                    return `
                        <div class="panel">
                            <h3>${item.name} Alert — ${level}</h3>
                            <p>Forecast-based risk score: ${score.toFixed(2)}%</p>
                            <p>Affected location: ${escapeHtml(locationLabel)}</p>
                            <p>Peak forecast date: ${
                                escapeHtml(item.data.peak_forecast_date || "Unavailable")
                            }</p>
                            <p>Experimental forecast estimate; not an official warning.</p>
                            <p>Pay attention to changing weather conditions.</p>
                        </div>
                    `;
                }).join("");
            }

            const recommendations = Array.isArray(result.recommendations)
                ? result.recommendations
                : [];

            safety.innerHTML = recommendations.length
                ? `<ul>${recommendations.map(item =>
                    `<li>${String(item).replace(/[&<>"']/g, char => ({
                        "&": "&amp;",
                        "<": "&lt;",
                        ">": "&gt;",
                        '"': "&quot;",
                        "'": "&#39;"
                    })[char])}</li>`
                ).join("")}</ul>`
                : "<p>Follow official weather and disaster-management advisories.</p>";

            status.textContent = coordinatePrecision === "district"
                ? `Climate risk analysis completed using approximate district-level coordinates (${coordinateResolvedName}). Exact city coordinates were not available.`
                : "Climate risk analysis completed. Data is based on the latest available forecast.";

        } catch (error) {
            console.error("Alerts & Warnings Error:", error);

            status.textContent = error.message;
            summary.textContent = "Unable to generate alert summary.";
            alertList.textContent = "Please check the backend and selected location.";
            safety.textContent = "Follow official IMD and local authority advisories.";

        } finally {
            refreshAlertsButton.disabled = false;
        }
    });
}

console.log("Alerts & Warnings module initialized.");


// =====================================
// 9. COMMUNITY PREPAREDNESS MODULE
// =====================================

const refreshPreparednessButton =
    document.getElementById("refreshPreparedness");

if (refreshPreparednessButton) {
    refreshPreparednessButton.addEventListener("click", async function () {

        const status = document.getElementById("prepStatus");
        const locationText = document.getElementById("prepLocation");
        const summary = document.getElementById("prepRiskSummary");
        const floodBox = document.getElementById("prepFlood");
        const heatBox = document.getElementById("prepHeat");
        const cycloneBox = document.getElementById("prepCyclone");
        const checklist = document.getElementById("prepChecklist");

        refreshPreparednessButton.disabled = true;
        status.textContent = "Analyzing climate risk and preparing safety guidance...";

        try {
            const city = document.getElementById("citySelect");
            const district = document.getElementById("districtSelect");

            if (!city || !city.value) {
                throw new Error("Please select a city from Climate Risk Map first.");
            }

            const selectedCity = city.options[city.selectedIndex];
            const cityName = selectedCity.dataset.cityName || selectedCity.text;
            const selectedDistrict = district?.options[district.selectedIndex];
            const districtName =
                selectedDistrict?.dataset.mapName || selectedDistrict?.text || "";
            
            const stateName = currentStateName || "";

            const locationLabel =
                `${stateName} / ${districtName} / ${cityName}`;

            let coordinates = getValidCoordinates(


            
                selectedCity.dataset.lat,
                selectedCity.dataset.lon
            );

            if (!coordinates) {
                coordinates = await geocodeUrbanLocalBody(
                    cityName,
                    districtName,
                    stateName,
                    city.value
                );
            }

            if (!coordinates) {
                throw new Error("Could not find coordinates for the selected city.");
            }

            locationText.textContent = locationLabel;

            const predictionPayload = {
                city: cityName,
                district: districtName,
                state: stateName,
                latitude: coordinates.latitude,
                longitude: coordinates.longitude
            };
            let result;
            try {
                result = await requestClimateRiskPrediction(
                    predictionPayload,
                    "preparedness"
                );
            } catch (predictionError) {
                if (!predictionError.rateLimited) throw predictionError;
                console.warn(
                    "[Preparedness] Backend forecast was rate-limited; retrying the existing ML model with browser-fetched Open-Meteo data."
                );
                const forecast = await fetchClimatePredictionForecast(coordinates);
                result = await requestClimateRiskPrediction(
                    { ...predictionPayload, forecast },
                    "preparedness"
                );
            }

            if (!result.risks || !result.overall) {
                throw new Error("Invalid climate risk data received.");
            }
           const locationKey = [stateName, districtName, cityName]
               .map(value => String(value || "").trim().toLowerCase())
               .join("|");

            document.dispatchEvent(new CustomEvent("climateRiskAlertsUpdated", {
                detail: {
                    source: "live-alert-refresh",
                    result: result,
                    locationLabel: locationLabel,
                    locationKey: locationKey,
                    latitude: coordinates.latitude,
                    longitude: coordinates.longitude
                } 
            }));
            function getRiskScore(risk) {
                if (!risk || risk.risk_percent === null ||
                    risk.risk_percent === undefined ||
                    !Number.isFinite(Number(risk.risk_percent))) {
                    return null;
                }

                return Number(risk.risk_percent);
            }

            function getSafetyLevel(score) {
                if (score === null) return "Unavailable";
                if (score < 25) return "Low";
                if (score < 50) return "Moderate";
                if (score < 75) return "High";
                return "Very High";
            }

            function renderSafetyGuidance(title, score, instructions) {
                const level = getSafetyLevel(score);

                return `
                    <h4>${title} — ${score === null ? "N/A" : score.toFixed(2) + "%"}</h4>
                    <p>Estimated exposure level: ${level}</p>
                    <ul>
                        ${instructions.map(item => `<li>${item}</li>`).join("")}
                    </ul>
                `;
            }

            const floodScore = getRiskScore(result.risks.flood);
            const heatScore = getRiskScore(result.risks.heatwave);
            const cycloneScore = getRiskScore(result.risks.cyclone);
            const overallScore = getRiskScore(result.overall);

            summary.innerHTML = `
                <h3>Overall Exposure: ${
                    overallScore === null
                        ? "N/A"
                        : overallScore.toFixed(2) + "%"
                }</h3>
                <p>Flood: ${floodScore === null ? "N/A" : floodScore.toFixed(2) + "%"}</p>
                <p>Heatwave: ${heatScore === null ? "N/A" : heatScore.toFixed(2) + "%"}</p>
                <p>Cyclone: ${cycloneScore === null ? "N/A" : cycloneScore.toFixed(2) + "%"}</p>
            `;

            floodBox.innerHTML = renderSafetyGuidance(
                "Flood Preparedness",
                floodScore,
                [
                    "Monitor official rainfall and flood warnings.",
                    "Avoid walking or driving through floodwater.",
                    "Keep drinking water, medicines and emergency supplies ready.",
                    "Move to higher ground if local authorities advise evacuation."
                ]
            );

            heatBox.innerHTML = renderSafetyGuidance(
                "Heatwave Preparedness",
                heatScore,
                [
                    "Drink water regularly and stay hydrated.",
                    "Avoid strenuous outdoor activity during peak afternoon heat.",
                    "Wear light, loose-fitting clothing.",
                    "Check on children, older adults and vulnerable people."
                ]
            );

            cycloneBox.innerHTML = renderSafetyGuidance(
                "Cyclone Preparedness",
                cycloneScore,
                [
                    "Monitor official IMD cyclone bulletins.",
                    "Keep a torch, charged phone, medicines and emergency kit ready.",
                    "Stay indoors during dangerous winds.",
                    "Follow evacuation instructions from local authorities."
                ]
            );

            checklist.innerHTML = `
                <ul>
                    <li><label><input type="checkbox"> Drinking water and food supplies ready</label></li>
                    <li><label><input type="checkbox"> First-aid kit and medicines available</label></li>
                    <li><label><input type="checkbox"> Torch, batteries and power bank charged</label></li>
                    <li><label><input type="checkbox"> Important documents stored safely</label></li>
                    <li><label><input type="checkbox"> Emergency contacts saved</label></li>
                    <li><label><input type="checkbox"> Nearest safe shelter identified</label></li>
                </ul>
            `;

            status.textContent =
                "Community preparedness guidance generated successfully.";

        } catch (error) {
            console.error("Community Preparedness Error:", error);

            status.textContent =
                error.message || "Unable to load preparedness guidance.";

            summary.textContent = "Risk information unavailable.";
            floodBox.textContent = "Unable to load flood guidance.";
            heatBox.textContent = "Unable to load heatwave guidance.";
            cycloneBox.textContent = "Unable to load cyclone guidance.";
            checklist.textContent = "Checklist unavailable.";
        } finally {
            refreshPreparednessButton.disabled = false;
        }
    });
}

console.log("Community Preparedness module initialized.");

// =====================================
// 10. ACCOUNT AND AUTHENTICATION
// =====================================

const resetTokenFromFragment = new URLSearchParams(
    window.location.hash.slice(1)
).get("reset_token");
let pendingPasswordResetToken = resetTokenFromFragment || "";

function showAccountScreen(screenId) {
    document.querySelectorAll(".account-screen").forEach(screen => {
        screen.hidden = screen.id !== screenId;
    });
    document.getElementById("accountStatus").textContent = "";
}

document.querySelectorAll("[data-auth-screen]").forEach(button => {
    button.addEventListener("click", () => {
        showAccountScreen(button.dataset.authScreen);
    });
});

document.querySelectorAll("[data-password-toggle]").forEach(button => {
    button.addEventListener("click", () => {
        const input = document.getElementById(button.dataset.passwordToggle);
        if (!input) return;
        const visible = input.type === "password";
        input.type = visible ? "text" : "password";
        button.textContent = visible ? "Hide" : "Show";
        button.setAttribute(
            "aria-label",
            `${visible ? "Hide" : "Show"} password`
        );
    });
});

function setAccountStatus(message, isError) {
    const status = document.getElementById("accountStatus");
    status.textContent = message;
    status.classList.toggle("account-status-error", Boolean(isError));
}

async function ensureCsrfToken() {
    if (csrfToken) return csrfToken;
    if (!csrfTokenRequest) {
        csrfTokenRequest = (async () => {
            const response = await fetch(getAuthApiUrl("csrf"), {
                method: "GET",
                credentials: "include",
                cache: "no-store"
            });
            const contentType = response.headers.get("content-type") || "";
            if (!contentType.toLowerCase().includes("application/json")) {
                throw new Error(
                    `Security token API returned HTTP ${response.status} with an unexpected response type.`
                );
            }
            const result = await response.json();
            if (!response.ok) {
                throw new Error(
                    result.message || "Could not obtain a security token."
                );
            }
            csrfToken = result.csrf_token;
            return csrfToken;
        })();
    }
    try {
        return await csrfTokenRequest;
    } finally {
        csrfTokenRequest = null;
    }
}

async function requestApi(url, method, payload, extraHeaders) {
    const normalizedMethod = (method || "GET").toUpperCase();
    const headers = new Headers(extraHeaders || {});
    const options = {
        method: normalizedMethod,
        credentials: "include",
        headers
    };
    const requestPath = new URL(url, window.location.origin).pathname;
    // The backend validates login origin separately and intentionally exempts
    // this endpoint from CSRF. Do not fetch/send a stale pre-login CSRF token.
    const isLoginRequest = normalizedMethod === "POST" &&
        requestPath === "/api/auth/login";
    const changesData = !isLoginRequest &&
        !["GET", "HEAD", "OPTIONS", "TRACE"].includes(normalizedMethod);
    if (payload !== undefined) {
        headers.set("Content-Type", "application/json");
        options.body = JSON.stringify(payload);
    }

    // Refresh a stale CSRF token once. The server rejects invalid CSRF tokens
    // before the requested route runs, so retrying this specific response is safe.
    for (let attempt = 0; attempt < 2; attempt += 1) {
        if (changesData) {
            if (attempt > 0) csrfToken = "";
            headers.set("X-CSRF-Token", await ensureCsrfToken());
        }

        const response = await fetch(url, options);
        const contentType = response.headers.get("content-type") || "";
        if (!contentType.toLowerCase().includes("application/json")) {
            throw new Error(
                `API returned HTTP ${response.status} with an unexpected response type.`
            );
        }

        const result = await response.json();
        if (result.csrf_token) csrfToken = result.csrf_token;

        if (response.ok) return result;

        const isCsrfFailure = response.status === 403 &&
            result.error === "CSRF token missing or invalid.";
        if (isCsrfFailure && attempt === 0 && changesData) {
            csrfToken = "";
            continue;
        }

        const error = new Error(
            result.message || result.error ||
            `Request failed (${response.status}).`
        );
        error.status = response.status;
        error.result = result;
        throw error;
    }

    throw new Error("The security token could not be refreshed. Please try again.");
}

function requestAuthApi(endpoint, method, payload) {
    return requestApi(getAuthApiUrl(endpoint), method, payload);
}

function requestAdminApi(endpoint, method, payload) {
    const url = new URL(`/api/admin/${endpoint}`, getAuthApiUrl("csrf"));
    return requestApi(url.toString(), method, payload);
}

async function fetchProtectedApi(url, options, feature) {
    const requestOptions = options || {};
    const headers = new Headers(requestOptions.headers || {});
    if (feature) headers.set("X-ClimateRisk-Feature", feature);

    // A browser can retain a CSRF token after its server-side session expires,
    // or after the session is replaced in another tab. The backend rejects
    // CSRF failures before the protected route runs, so this one retry is safe.
    for (let attempt = 0; attempt < 2; attempt += 1) {
        if (attempt > 0) {
            csrfToken = "";
            csrfTokenRequest = null;
        }
        headers.set("X-CSRF-Token", await ensureCsrfToken());

        const response = await fetch(url, {
            ...requestOptions,
            credentials: "include",
            headers
        });

        if (response.status === 403) {
            const body = await response.clone().json().catch(() => null);
            const csrfFailure = body &&
                body.error === "CSRF token missing or invalid.";
            if (csrfFailure && attempt === 0) {
                continue;
            }
        }

        return response;
    }

    throw new Error("The security token could not be refreshed. Please sign in again.");
}

function setAccountSignedIn(signedIn) {
    if (!signedIn) {
        authenticatedUser = null;
        updateNavigationAccess();
    }

    const accountName = signedIn
        ? String(authenticatedUser?.full_name || "").trim()
        : "";
    const accountShortcutTitle = document.getElementById("accountShortcutTitle");
    const accountShortcutStatus = document.getElementById("accountShortcutStatus");
    const accountShortcutAvatar = document.querySelector("#accountShortcut .avatar");

    if (accountShortcutTitle) {
        accountShortcutTitle.textContent = accountName || (signedIn ? "My Account" : "Account");
    }
    if (accountShortcutStatus) {
        accountShortcutStatus.textContent =
            signedIn ? "Signed in" : "Sign in or create an account";
    }
    if (accountShortcutAvatar) {
        accountShortcutAvatar.textContent = accountName
            ? Array.from(accountName)[0].toLocaleUpperCase()
            : "C";
        accountShortcutAvatar.setAttribute(
            "aria-label",
            accountName ? `Account for ${accountName}` : "ClimateRisk AI account"
        );
    }
}

function updateNavigationAccess() {
    document.querySelectorAll("[data-protected-navigation]").forEach(link => {
        const permission = pagePermissions[link.dataset.page];
        const canAccess = Boolean(authenticatedUser) && (
            authenticatedUser.role === "admin" ||
            authenticatedUser.permissions?.includes(permission)
        );
        link.hidden = false;
        link.title = canAccess
            ? ""
            : authenticatedUser
                ? "Your account does not have permission to access this module."
                : "Sign in to access this module.";
    });
    document.getElementById("adminNavLink").hidden =
        authenticatedUser?.role !== "admin";
}

async function loadAccountProfile() {
    if (pendingPasswordResetToken) return;
    const accountPage = document.getElementById("account");
    const accountPageIsActive = () => accountPage.classList.contains("active");

    try {
        const result = await requestAuthApi("profile", "GET");
        const user = result.user;
        authenticatedUser = user;
        updateNavigationAccess();
        document.getElementById("profileEmail").textContent = user.email;
        document.getElementById("profilePhone").textContent = user.phone;
        document.getElementById("profileFullName").textContent = user.full_name;
        document.getElementById("profileFullNameInput").value = user.full_name;
        document.getElementById("profileEmailInput").value = user.email;
        document.getElementById("profilePhoneInput").value = user.phone;
        const createdAt = user.created_at
            ? new Date(`${user.created_at.replace(" ", "T")}Z`)
            : null;
        document.getElementById("profileCreatedAt").textContent =
            createdAt && !Number.isNaN(createdAt.getTime())
                ? `Account created ${createdAt.toLocaleDateString()}`
                : "Account details";
        setAccountSignedIn(true);
        if (accountPageIsActive()) {
            showAccountScreen("profileScreen");
        }
        return true;
    } catch (error) {
        if (error.status === 401 || error.status === 403) {
            setAccountSignedIn(false);
            if (!accountPageIsActive()) {
                openPage("account");
            }
            if (error.status === 401) {
                showAccountScreen("loginScreen");
            } else {
                document.getElementById("accessDeniedMessage").textContent =
                    error.message;
                showAccountScreen("accessDeniedScreen");
            }
            return false;
        }

        console.error("Could not load the account profile:", error);
        if (!authenticatedUser) {
            showAccountScreen("loginScreen");
        }
        setAccountStatus(
            error.message || "Your profile could not be loaded.",
            true
        );
        return false;
    }
}

const adminPermissionLabels = {
    dashboard: "Dashboard",
    "risk-prediction": "Risk prediction",
    "climate-map": "Climate map",
    "digital-twin": "Digital twin",
    vulnerability: "Vulnerability",
    alerts: "Alerts",
    preparedness: "Preparedness"
};

function appendAdminCell(row, value) {
    const cell = document.createElement("td");
    cell.textContent = value == null ? "" : String(value);
    row.appendChild(cell);
    return cell;
}

function showAdminMessage(message, isError) {
    const status = document.getElementById("adminUsersStatus");
    status.textContent = message;
    status.classList.toggle("account-status-error", Boolean(isError));
}

async function loadAdminUsers() {
    const search = document.getElementById("adminUserSearch").value.trim();
    const statusFilter = document.getElementById("adminUserStatus").value;
    const query = new URLSearchParams();
    if (search) query.set("q", search);
    if (statusFilter) query.set("status", statusFilter);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    const result = await requestAdminApi(`users${suffix}`, "GET");
    renderAdminUsers(result.users);
}

function renderAdminUsers(users) {
    const body = document.getElementById("adminUsersBody");
    body.replaceChildren();
    if (!users.length) {
        const row = document.createElement("tr");
        const cell = appendAdminCell(row, "No users match this search.");
        cell.colSpan = 7;
        body.appendChild(row);
        return;
    }

    users.forEach(user => {
        const row = document.createElement("tr");
        appendAdminCell(row, user.full_name);
        appendAdminCell(row, user.email);
        appendAdminCell(row, user.phone);
        appendAdminCell(row, formatRegistrationDate(user.created_at));
        const state = user.access_enabled ? user.status : "blocked";
        const statusCell = appendAdminCell(
            row,
            state.charAt(0).toUpperCase() + state.slice(1)
        );
        statusCell.classList.add("user-status-cell", `user-status-${state}`);

        const permissionCell = document.createElement("td");
        const permissionDetails = document.createElement("details");
        const permissionSummary = document.createElement("summary");
        permissionSummary.textContent = "Edit";
        permissionDetails.appendChild(permissionSummary);
        const permissionList = document.createElement("div");
        permissionList.className = "admin-permission-list";
        Object.entries(adminPermissionLabels).forEach(([permission, label]) => {
            const permissionLabel = document.createElement("label");
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.value = permission;
            checkbox.checked = user.permissions.includes(permission);
            permissionLabel.append(checkbox, document.createTextNode(label));
            permissionList.appendChild(permissionLabel);
        });
        const savePermissions = document.createElement("button");
        savePermissions.type = "button";
        savePermissions.className = "admin-action-button";
        savePermissions.textContent = "Save";
        savePermissions.addEventListener("click", async () => {
            const permissions = Array.from(
                permissionList.querySelectorAll('input[type="checkbox"]:checked')
            ).map(input => input.value);
            await runAdminAction(async () => requestAdminApi(
                `users/${user.id}/permissions`,
                "PUT",
                { permissions }
            ), "Permissions updated.");
        });
        permissionList.appendChild(savePermissions);
        permissionDetails.appendChild(permissionList);
        permissionCell.appendChild(permissionDetails);
        row.appendChild(permissionCell);

        const actionsCell = document.createElement("td");
        const actions = document.createElement("div");
        actions.className = "admin-actions";
        addAdminActionButton(
            actions,
            user.access_enabled ? "Block" : "Unblock",
            () => requestAdminApi(
                `users/${user.id}/${user.access_enabled ? "block" : "unblock"}`,
                "POST",
                {}
            )
        );
        addAdminActionButton(actions, "Reset password", () => requestAdminApi(
            `users/${user.id}/password-reset`, "POST", {}
        ));
        addAdminActionButton(actions, "Delete", async () => {
            if (!window.confirm(`Delete the account for ${user.full_name}? This cannot be undone.`)) {
                return null;
            }
            return requestAdminApi(`users/${user.id}`, "DELETE");
        }, true);
        actionsCell.appendChild(actions);
        row.appendChild(actionsCell);
        body.appendChild(row);
    });
}

function formatRegistrationDate(value) {
    if (!value) return "—";
    const date = new Date(`${String(value).replace(" ", "T")}Z`);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
}

function addAdminActionButton(container, label, action, isDanger) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = isDanger
        ? "admin-action-button admin-action-danger"
        : "admin-action-button";
    button.textContent = label;
    button.addEventListener("click", async () => {
        await runAdminAction(action, `${label} complete.`);
    });
    container.appendChild(button);
}

async function runAdminAction(action, successMessage) {
    showAdminMessage("Updating user access…", false);
    try {
        const result = await action();
        if (!result) {
            showAdminMessage("", false);
            return;
        }
        showAdminMessage(result.message || successMessage, false);
        await loadAdminDashboard(true);
    } catch (error) {
        showAdminMessage(error.message || "The admin action failed.", true);
    }
}

function renderAdminLogList(containerId, entries, describeEntry) {
    const container = document.getElementById(containerId);
    container.replaceChildren();
    if (!entries.length) {
        const empty = document.createElement("p");
        empty.className = "admin-log-empty";
        empty.textContent = "No recent activity.";
        container.appendChild(empty);
        return;
    }
    entries.forEach(entry => {
        const item = document.createElement("div");
        item.className = "admin-log-entry";
        const summary = document.createElement("strong");
        summary.textContent = describeEntry(entry);
        const metadata = document.createElement("small");
        metadata.textContent = formatRegistrationDate(entry.created_at);
        item.append(summary, metadata);
        container.appendChild(item);
    });
}

async function loadAdminDashboard(preserveMessage) {
    try {
        const [summary, system, users, loginHistory, audit] = await Promise.all([
            requestAdminApi("summary", "GET"),
            requestAdminApi("system", "GET"),
            requestAdminApi("users", "GET"),
            requestAdminApi("login-history", "GET"),
            requestAdminApi("audit-logs", "GET")
        ]);
        document.getElementById("adminTotalUsers").textContent =
            summary.users.total;
        document.getElementById("adminApprovedUsers").textContent =
            summary.users.approved;
        document.getElementById("adminRestrictedUsers").textContent =
            summary.users.restricted;
        document.getElementById("adminBackendStatus").textContent =
            system.backend.status;
        document.getElementById("adminApiStatus").textContent =
            system.api.status;
        document.getElementById("adminModelStatus").textContent =
            system.model.status;
        renderAdminLogList(
            "adminSystemErrors",
            system.errors,
            error => `${error.level}: ${error.source} — ${error.message}`
        );
        renderAdminUsers(users.users);
        renderAdminLogList(
            "adminLoginHistory",
            loginHistory.login_history,
            entry => `${entry.full_name || entry.account_identifier}: ${entry.outcome}`
        );
        renderAdminLogList(
            "adminAuditLogs",
            audit.audit_logs,
            entry => `${entry.actor_name || "System"}: ${entry.action}`
        );
        if (!preserveMessage) showAdminMessage("", false);
    } catch (error) {
        if (error.status === 401 || error.status === 403) {
            setAccountSignedIn(false);
            openPage("account");
            document.getElementById("accessDeniedMessage").textContent =
                error.message;
            showAccountScreen(
                error.status === 401 ? "loginScreen" : "accessDeniedScreen"
            );
        }
        showAdminMessage(error.message || "Admin information could not be loaded.", true);
    }
}

document.getElementById("refreshAdminDashboard").addEventListener(
    "click",
    loadAdminDashboard
);
document.getElementById("adminUserStatus").addEventListener(
    "change",
    () => loadAdminUsers().catch(error => showAdminMessage(error.message, true))
);
let adminSearchTimer;
document.getElementById("adminUserSearch").addEventListener("input", () => {
    window.clearTimeout(adminSearchTimer);
    adminSearchTimer = window.setTimeout(
        () => loadAdminUsers().catch(error => showAdminMessage(error.message, true)),
        250
    );
});

document.getElementById("loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;

    const identifier = document.getElementById("loginIdentifier").value.trim();
    const password = document.getElementById("loginPassword").value;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    setAccountStatus("Signing in…", false);
    try {
        // Do not block a manual login on the page-load profile/CSRF check.
        // Login has its own same-origin protection on the backend.
        if (authenticatedUser) {
            openPage(authenticatedUser.role === "admin"
                ? "admin-dashboard"
                : "dashboard");
            return;
        }

        await requestAuthApi("login", "POST", { identifier, password });
        document.getElementById("loginPassword").value = "";
        if (await loadAccountProfile()) {
            openPage(authenticatedUser.role === "admin"
                ? "admin-dashboard"
                : "dashboard");
        }
    } catch (error) {
        if (error.status === 403) {
            document.getElementById("accessDeniedMessage").textContent =
                error.message || "Your account does not currently have access.";
            showAccountScreen("accessDeniedScreen");
        } else {
            setAccountStatus(error.message || "Sign in failed.", true);
        }
    } finally {
        button.disabled = false;
    }
});

document.getElementById("signupForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const password = document.getElementById("signupPassword");
    const confirmPassword = document.getElementById("signupConfirmPassword");
    const phone = document.getElementById("signupPhone");
    const digitCount = phone.value.replace(/\D/g, "").length;
    confirmPassword.setCustomValidity(
        password.value === confirmPassword.value
            ? ""
            : "Passwords do not match."
    );
    if (digitCount < 10 || digitCount > 15) {
        phone.setCustomValidity("Enter a phone number containing 10–15 digits.");
    } else {
        phone.setCustomValidity("");
    }
    if (!form.reportValidity()) return;

    const payload = {
        full_name: document.getElementById("signupFullName").value,
        email: document.getElementById("signupEmail").value,
        phone: phone.value,
        password: password.value,
        confirm_password: confirmPassword.value
    };
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    setAccountStatus("Creating and activating your account…", false);
    try {
        await requestAuthApi("signup", "POST", payload);
        await requestAuthApi("login", "POST", {
            identifier: payload.email,
            password: payload.password
        });
        form.reset();
        if (await loadAccountProfile()) {
            openPage(authenticatedUser.role === "admin"
                ? "admin-dashboard"
                : "dashboard");
            setAccountStatus("Your account is active. Welcome to ClimateRisk AI!", false);
        }
    } catch (error) {
        setAccountStatus(error.message || "Account creation failed.", true);
    } finally {
        button.disabled = false;
    }
});

document.getElementById("profileForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const phone = document.getElementById("profilePhoneInput");
    const newPassword = document.getElementById("profileNewPassword");
    const confirmPassword = document.getElementById("profileConfirmPassword");
    const digitCount = phone.value.replace(/\D/g, "").length;
    phone.setCustomValidity(
        digitCount >= 10 && digitCount <= 15
            ? ""
            : "Enter a phone number containing 10–15 digits."
    );
    confirmPassword.setCustomValidity(
        !newPassword.value || newPassword.value === confirmPassword.value
            ? ""
            : "Passwords do not match."
    );
    if (!form.reportValidity()) return;

    const payload = {
        full_name: document.getElementById("profileFullNameInput").value,
        email: document.getElementById("profileEmailInput").value,
        phone: phone.value
    };
    if (newPassword.value) {
        payload.current_password =
            document.getElementById("profileCurrentPassword").value;
        payload.password = newPassword.value;
        payload.confirm_password = confirmPassword.value;
    }

    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    setAccountStatus("Saving profile…", false);
    try {
        const result = await requestAuthApi("profile", "PUT", payload);
        document.getElementById("profileCurrentPassword").value = "";
        newPassword.value = "";
        confirmPassword.value = "";
        if (await loadAccountProfile()) {
            setAccountStatus(result.message, false);
        }
    } catch (error) {
        setAccountStatus(error.message || "Profile update failed.", true);
    } finally {
        button.disabled = false;
    }
});

document.getElementById("forgotPasswordForm").addEventListener(
    "submit",
    async event => {
        event.preventDefault();
        const form = event.currentTarget;
        if (!form.reportValidity()) return;
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        setAccountStatus("Requesting password reset…", false);
        try {
            const result = await requestAuthApi("forgot-password", "POST", {
                email: document.getElementById("forgotEmail").value.trim()
            });
            setAccountStatus(result.message, false);
        } catch (error) {
            setAccountStatus(error.message || "Password reset is unavailable.", true);
        } finally {
            button.disabled = false;
        }
    }
);

document.getElementById("resetPasswordForm").addEventListener(
    "submit",
    async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const password = document.getElementById("resetPassword");
        const confirmPassword = document.getElementById("resetConfirmPassword");
        confirmPassword.setCustomValidity(
            password.value === confirmPassword.value
                ? ""
                : "Passwords do not match."
        );
        if (!form.reportValidity()) return;
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        setAccountStatus("Updating your password…", false);
        try {
            const result = await requestAuthApi("reset-password", "POST", {
                token: pendingPasswordResetToken,
                password: password.value,
                confirm_password: confirmPassword.value
            });
            csrfToken = "";
            pendingPasswordResetToken = "";
            form.reset();
            const currentUrl = new URL(window.location.href);
            currentUrl.searchParams.delete("reset_token");
            currentUrl.hash = "";
            window.history.replaceState(null, "", currentUrl.toString());
            showAccountScreen("loginScreen");
            setAccountStatus(result.message, false);
        } catch (error) {
            setAccountStatus(error.message || "Password reset failed.", true);
        } finally {
            button.disabled = false;
        }
    }
);

document.getElementById("logoutButton").addEventListener(
    "click",
    async () => {
        const button = document.getElementById("logoutButton");
        button.disabled = true;
        try {
            const result = await requestAuthApi("logout", "POST");
            csrfToken = "";
            setAccountSignedIn(false);
            showAccountScreen("loginScreen");
            setAccountStatus(result.message, false);
        } catch (error) {
            setAccountStatus(error.message || "Sign out failed.", true);
        } finally {
            button.disabled = false;
        }
    }
);

let authenticationInitializationPromise = null;

if (pendingPasswordResetToken) {
    openPage("account");
    showAccountScreen("resetScreen");
}

function initializeAuthentication() {
    if (authenticationInitializationPromise) {
        return authenticationInitializationPromise;
    }
    authenticationInitializationPromise = (async () => {
        if (pendingPasswordResetToken) {
            try {
                await ensureCsrfToken();
            } catch (error) {
                setAccountStatus(error.message, true);
            }
            return;
        }

        try {
            await ensureCsrfToken();
            const profileLoaded = await loadAccountProfile();
            if (!profileLoaded) return;
            openPage(authenticatedUser.role === "admin"
                ? "admin-dashboard"
                : "dashboard");
        } catch (error) {
            setAccountSignedIn(false);
            showAccountScreen("loginScreen");
            setAccountStatus(error.message || "Sign in to continue.", true);
        }
    })();
    return authenticationInitializationPromise;
}

initializeAuthentication();

console.log("Account and authentication module initialized.");


// =====================================
// CLIMATERISK AI - ADVANCED CHAT ASSISTANT
// Uses the existing authenticated Flask session and CSRF helper.
// =====================================
(function initializeClimateChat() {
    const launcher = document.getElementById("climateChatLauncher");
    const panel = document.getElementById("climateChatPanel");
    const closeButton = document.getElementById("climateChatClose");
    const newButton = document.getElementById("climateChatNew");
    const form = document.getElementById("climateChatForm");
    const input = document.getElementById("climateChatInput");
    const sendButton = document.getElementById("climateChatSend");
    const messagesBox = document.getElementById("climateChatMessages");
    const statusBox = document.getElementById("climateChatStatus");
    const contextBox = document.getElementById("climateChatContext");
    const suggestions = document.getElementById("climateChatSuggestions");

    if (!launcher || !panel || !form || !input || !messagesBox) return;

    let conversation = [];
    let waitingForReply = false;

    function setOpen(open) {
        panel.hidden = !open;
        launcher.setAttribute("aria-expanded", String(open));
        if (open) {
            window.setTimeout(() => input.focus(), 30);
            refreshContextLabel();
        }
    }

    function addMessage(role, text, isError) {
        const row = document.createElement("div");
        row.className = `climate-chat-message ${role}${isError ? " error" : ""}`;
        const bubble = document.createElement("div");
        bubble.className = "climate-chat-message-bubble";
        bubble.textContent = text;
        row.appendChild(bubble);
        messagesBox.appendChild(row);
        messagesBox.scrollTop = messagesBox.scrollHeight;
        return row;
    }

    function getSelectedOptionText(selectId) {
        const select = document.getElementById(selectId);
        if (!select || select.selectedIndex < 0) return "";
        const option = select.options[select.selectedIndex];
        return option && option.value ? option.textContent.trim() : "";
    }

    function readPanelText(id, maxLength) {
        const element = document.getElementById(id);
        if (!element) return "";
        return (element.innerText || element.textContent || "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, maxLength || 1200);
    }

    function collectClimateChatContext() {
        return {
            selected_location: {
                state: getSelectedOptionText("stateSelect"),
                district: getSelectedOptionText("districtSelect"),
                city: getSelectedOptionText("citySelect")
            },
            current_dashboard_risk: readPanelText("dashboardRiskPanel", 1400),
            prediction_results: readPanelText("predictionRiskPanel", 1400),
            map_results: readPanelText("mapRiskPanel", 1200),
            digital_twin: readPanelText("twinWeatherReadout", 1000) +
                " " + readPanelText("twinResults", 1000),
            vulnerability: readPanelText("vulnerabilitySummary", 1000) +
                " " + readPanelText("vulnDimensionResults", 1200),
            alerts: readPanelText("alertForecast", 1400) +
                " " + readPanelText("hazardWiseAlerts", 1000) +
                " " + readPanelText("riskChangeDetection", 700),
            preparedness: readPanelText("prepRiskSummary", 800) +
                " " + readPanelText("prepFlood", 600) +
                " " + readPanelText("prepHeat", 600) +
                " " + readPanelText("prepCyclone", 600)
        };
    }

    function refreshContextLabel() {
        const location = [
            getSelectedOptionText("stateSelect"),
            getSelectedOptionText("districtSelect"),
            getSelectedOptionText("citySelect")
        ].filter(Boolean).join(" / ");
        contextBox.textContent = location
            ? `Selected location: ${location}. The assistant uses data currently loaded in your modules.`
            : "No city selected yet. Select a location and load its analysis for location-specific answers.";
    }

    async function sendMessage(message) {
        const cleanMessage = String(message || "").trim();
        if (!cleanMessage || waitingForReply) return;

        if (!authenticatedUser) {
            addMessage("assistant", "Please sign in to ClimateRisk AI before using the AI assistant.", true);
            return;
        }

        addMessage("user", cleanMessage);
        conversation.push({ role: "user", content: cleanMessage });
        conversation = conversation.slice(-6);
        input.value = "";
        statusBox.textContent = "Climate assistant is thinking...";
        waitingForReply = true;
        sendButton.disabled = true;

        const typing = addMessage("assistant", "Analyzing your question and available project data...");

        try {
            const response = await fetchProtectedApi(
                new URL("/api/chat", getClimateRiskApiUrl()).toString(),
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        message: cleanMessage,
                        history: conversation.slice(0, -1),
                        context: collectClimateChatContext()
                    })
                }
            );

            const contentType = response.headers.get("content-type") || "";
            const result = contentType.toLowerCase().includes("application/json")
                ? await response.json()
                : {};
            if (!response.ok) {
                throw new Error(result.message || result.error ||
                    `Chat service returned HTTP ${response.status}.`);
            }
            if (!result || typeof result.reply !== "string" || !result.reply.trim()) {
                throw new Error("The AI service returned an empty response.");
            }

            typing.remove();
            addMessage("assistant", result.reply.trim());
            conversation.push({ role: "assistant", content: result.reply.trim() });
            conversation = conversation.slice(-6);
            statusBox.textContent = "";
        } catch (error) {
            typing.remove();
            const messageText = error.message ||
                "The AI assistant could not respond. Please try again.";
            addMessage("assistant", messageText, true);
            statusBox.textContent = "If this continues, check backend and AI API configuration.";
            console.error("ClimateRisk AI chat error:", error);
        } finally {
            waitingForReply = false;
            sendButton.disabled = false;
            input.focus();
            messagesBox.scrollTop = messagesBox.scrollHeight;
            refreshContextLabel();
        }
    }

    launcher.addEventListener("click", () => setOpen(panel.hidden));
    closeButton.addEventListener("click", () => setOpen(false));
    newButton.addEventListener("click", () => {
        conversation = [];
        messagesBox.replaceChildren();
        addMessage("assistant", "New chat started. Ask me about the selected location, weather forecast, climate-risk results, vulnerability, alerts, or preparedness.");
        statusBox.textContent = "";
        refreshContextLabel();
        input.focus();
    });

    form.addEventListener("submit", event => {
        event.preventDefault();
        sendMessage(input.value);
    });

    input.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            form.requestSubmit();
        }
    });

    if (suggestions) {
        suggestions.addEventListener("click", event => {
            const button = event.target.closest("[data-chat-prompt]");
            if (button) sendMessage(button.dataset.chatPrompt);
        });
    }

    document.querySelectorAll("#stateSelect, #districtSelect, #citySelect").forEach(select => {
        select.addEventListener("change", refreshContextLabel);
    });

    console.log("ClimateRisk AI advanced chat interface initialized.");
})();
