








// ============================================
// CLIMATERISK AI - LOCATION-AWARE ALERTS MODULE
// Replace the complete contents of alerts-enhanced.js with this file.
// ============================================

(function () {
    "use strict";

    const HISTORY_KEY = "climateRiskHistory";
    const INCIDENT_KEY = "climateIncidentReports";
    const NOTIFICATION_KEY = "climateNotificationHistory";
    const ASSESSMENT_KEY = "climateVulnerabilityByLocation";
    let activeLocationKey = "";
    let activeLocationLabel = "";
    let latestCoordinates = null;
    let currentRequest = 0;

    const $ = id => document.getElementById(id);

    function read(key) {
        try {
            const value = JSON.parse(localStorage.getItem(key) || "[]");
            return Array.isArray(value) ? value : [];
        } catch (_) { return []; }
    }

    function readObject(key) {
        try {
            const value = JSON.parse(localStorage.getItem(key) || "{}");
            return value && typeof value === "object" && !Array.isArray(value) ? value : {};
        } catch (_) { return {}; }
    }

    function save(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); }
        catch (error) { console.warn("Alerts local save failed:", error); }
    }

    function text(id, value) {
        const el = $(id);
        if (el) el.textContent = value;
    }

    function node(parent, tag, value) {
        const el = document.createElement(tag);
        el.textContent = value;
        parent.appendChild(el);
        return el;
    }

    function number(value) {
        if (value === null || value === undefined || value === "") return null;
        const n = Number(value);
        return Number.isFinite(n) ? n : null;
    }

    function fmt(value, digits = 1) {
        const n = number(value);
        return n === null ? "N/A" : n.toFixed(digits);
    }

    function cleanLabel(value) {
        return String(value || "").trim().replace(/\s+/g, " ");
    }

    function getSelectedLocation() {
        const state = $("stateSelect");
        const district = $("districtSelect");
        const city = $("citySelect");
        if (!state || !district || !city || !state.value || !district.value || !city.value) {
            return null;
        }

        const stateOption = state.options[state.selectedIndex];
        const districtOption = district.options[district.selectedIndex];
        const cityOption = city.options[city.selectedIndex];

        const stateName = cleanLabel(stateOption?.dataset.mapName || stateOption?.text);
        const districtName = cleanLabel(districtOption?.dataset.mapName || districtOption?.text);
        const cityName = cleanLabel(cityOption?.dataset.cityName || cityOption?.text);

        if (!stateName || !districtName || !cityName) return null;

        const key = [stateName, districtName, cityName]
            .map(v => v.toLocaleLowerCase("en-IN"))
            .join("|");

        const lat = number(cityOption?.dataset.lat);
        const lon = number(cityOption?.dataset.lon);

        return {
            state: stateName,
            district: districtName,
            city: cityName,
            key,
            label: `${stateName} / ${districtName} / ${cityName}`,
            coordinates: lat !== null && lon !== null ? { latitude: lat, longitude: lon } : null
        };
    }

    function clearLocationPanels(message) {
        [
            "alertForecast", "officialAdvisories", "hazardWiseAlerts",
            "riskChangeDetection", "communityImpact", "shelterPlanning"
        ].forEach(id => {
            const el = $(id);
            if (el) el.textContent = message;
        });
        text("alertLocation", activeLocationLabel || "Select a city from Climate Risk Map");
        text("alertStatus", message);
        text("alertSummary", "Refresh alerts for the selected location.");
        text("alertsSummary", "Refresh alerts for the selected location.");
        text("alertsList", message);
        text("alertsSafety", "Follow official IMD and local administration advisories.");
    }

    function syncLocation() {
        const selected = getSelectedLocation();
        const nextKey = selected ? selected.key : "";

        if (nextKey === activeLocationKey) return;

        activeLocationKey = nextKey;
        activeLocationLabel = selected ? selected.label : "";
        latestCoordinates = selected ? selected.coordinates : null;
        currentRequest++;

        clearLocationPanels(
            selected
                ? `Location changed to ${selected.label}. Refresh Climate Alerts to load fresh location-specific data.`
                : "Select State, District and City on Climate Risk Map first."
        );

        renderIncidentHistory();
        loadAssessmentForSelectedLocation();
    }

    function showHazards(result, locationLabel) {
        const container = $("hazardWiseAlerts");
        if (!container) return;
        container.replaceChildren();

        [
            ["Flood", result.risks?.flood],
            ["Heatwave", result.risks?.heatwave],
            ["Cyclone", result.risks?.cyclone]
        ].forEach(([name, data]) => {
            const card = document.createElement("div");
            card.className = "alert-hazard-item";
            node(card, "h4", name);
            node(card, "p", "Risk estimate: " + fmt(data?.risk_percent, 2) + "%");
            node(card, "p", "Classification: " + (data?.classification || "Not validated / unavailable"));
            container.appendChild(card);
        });

        node(container, "small",
            `Selected location: ${locationLabel}. Experimental weather-trigger model scores, not disaster probabilities or official warnings.`);
    }

    function saveAndRenderRiskHistory(result, location) {
        const score = number(result.overall?.risk_percent);
        const container = $("riskChangeDetection");
        if (!container) return;
        if (score === null) {
            container.textContent = "Current overall risk score is unavailable.";
            return;
        }

        const history = read(HISTORY_KEY);
        const previous = history.find(item =>
            item && item.locationKey === location.key &&
            item.source === "live-alert-refresh" &&
            number(item.score) !== null
        );

        if (!previous) {
            container.textContent = `First live analysis recorded for ${location.label}. Future refreshes for this same city will be compared.`;
        } else {
            const delta = score - Number(previous.score);
            const change = delta > 0
                ? `increased by ${delta.toFixed(2)} percentage points`
                : delta < 0
                    ? `decreased by ${Math.abs(delta).toFixed(2)} percentage points`
                    : "has not changed";
            container.textContent =
                `Previous: ${fmt(previous.score, 2)}% | Current: ${fmt(score, 2)}% | Risk ${change} since the previous analysis.`;
        }

        history.unshift({
            locationKey: location.key,
            location: location.label,
            score,
            source: "live-alert-refresh",
            date: new Date().toISOString()
        });
        save(HISTORY_KEY, history.slice(0, 100));
    }

   
async function loadSevenDayForecast(location, coordinates, requestId) {
    const box = $("alertForecast");
    if (!box) return;

    box.textContent = "Loading 7-day weather forecast for " + location.label + "...";

    try {
        const url = "https://api.open-meteo.com/v1/forecast" +
            `?latitude=${encodeURIComponent(coordinates.latitude)}` +
            `&longitude=${encodeURIComponent(coordinates.longitude)}` +
            "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max,weather_code" +
            "&forecast_days=7&timezone=auto";

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error("Weather forecast service returned HTTP " + response.status);
        }

        const data = await response.json();

        if (requestId !== currentRequest || activeLocationKey !== location.key) return;

        const daily = data.daily;

        if (!daily || !Array.isArray(daily.time)) {
            throw new Error("Forecast data is unavailable.");
        }

        box.replaceChildren();

        node(box, "p", `7-day weather forecast for ${location.label} (Open-Meteo).`);

        const table = document.createElement("div");
        table.className = "alert-forecast-grid";

        daily.time.forEach((date, i) => {
            const item = document.createElement("div");
            item.className = "alert-hazard-item";

            node(item, "strong", date);
            node(item, "p", `Temperature: ${fmt(daily.temperature_2m_min?.[i])}–${fmt(daily.temperature_2m_max?.[i])} °C`);
            node(item, "p", `Rainfall: ${fmt(daily.precipitation_sum?.[i])} mm`);
            node(item, "p", `Maximum wind: ${fmt(daily.wind_speed_10m_max?.[i])} km/h`);

            table.appendChild(item);
        });

        box.appendChild(table);

        node(box, "small", "Weather forecast values are not individual daily ML risk predictions.");

    } catch (error) {
        if (requestId !== currentRequest || activeLocationKey !== location.key) return;
        throw error;
    }
}

    function renderOfficialLinks(location) {
        const box = $("officialAdvisories");
        if (!box) return;
        box.replaceChildren();
        node(box, "p", `No verified live government advisory feed is connected for ${location.label}.`);
        node(box, "p", "Check these official sources for current warnings:");
        const links = [
            ["India Meteorological Department (IMD)", "https://mausam.imd.gov.in/"],
            ["National Disaster Management Authority (NDMA)", "https://ndma.gov.in/"]
        ];
        links.forEach(([label, href]) => {
            const p = document.createElement("p");
            const a = document.createElement("a");
            a.href = href;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            a.textContent = label;
            p.appendChild(a);
            box.appendChild(p);
        });
        node(box, "small", "AI estimates in this project are not official government alerts.");
    }

    function getAssessmentSnapshot() {
        const ids = [
            "vulnPopulation", "vulnChildren", "vulnElderly", "vulnHouses",
            "vulnKutcha", "vulnHospitals", "vulnSchools", "vulnExposedSchools",
            "vulnRoads", "vulnExposedRoads", "vulnAffectedPopulation",
            "vulnDataYear", "vulnDataSource"
        ];
        const values = {};
        ids.forEach(id => {
            const field = $(id);
            if (field) values[id] = field.value;
        });
        return values;
    }

    function saveAssessmentForSelectedLocation() {
        const location = getSelectedLocation();
        if (!location) return;
        const values = getAssessmentSnapshot();
        const hasValues = Object.values(values).some(v => String(v || "").trim() !== "");
        if (!hasValues) return;

        const all = readObject(ASSESSMENT_KEY);
        all[location.key] = {
            location: location.label,
            values,
            savedAt: new Date().toISOString()
        };
        save(ASSESSMENT_KEY, all);
    }

    function loadAssessmentForSelectedLocation() {
        const box = $("communityImpact");
        if (!box) return;
        const location = getSelectedLocation();
        if (!location) {
            box.textContent = "Select a city to view its community assessment.";
            return;
        }

        const record = readObject(ASSESSMENT_KEY)[location.key];
        if (!record) {
            box.textContent =
                `No community assessment has been saved for ${location.label}. Open Vulnerability Analysis, enter this city's verified data and run the assessment.`;
            return;
        }

        const v = record.values || {};
        const val = id => number(v[id]);
        box.replaceChildren();
        node(box, "p", `Saved Vulnerability Assessment for ${record.location}.`);
        const list = document.createElement("ul");
        const population = val("vulnPopulation");
        const affected = val("vulnAffectedPopulation");
        const houses = val("vulnHouses");
        const kutcha = val("vulnKutcha");
        const schools = val("vulnSchools");
        const exposedSchools = val("vulnExposedSchools");
        const roads = val("vulnRoads");
        const exposedRoads = val("vulnExposedRoads");

        if (population !== null) node(list, "li", `Total population: ${population.toLocaleString("en-IN")}`);
        if (affected !== null) node(list, "li", `Population entered inside hazard zone: ${affected.toLocaleString("en-IN")}`);
        if (houses !== null) node(list, "li", `Total houses: ${houses.toLocaleString("en-IN")}`);
        if (kutcha !== null) node(list, "li", `Kutcha houses: ${kutcha.toLocaleString("en-IN")}${houses > 0 ? ` (${(kutcha / houses * 100).toFixed(1)}%)` : ""}`);
        if (schools !== null) node(list, "li", `Schools: ${schools}${exposedSchools !== null ? `; in hazard zone: ${exposedSchools}` : ""}`);
        if (roads !== null) node(list, "li", `Total road length: ${roads} km${exposedRoads !== null ? `; exposed: ${exposedRoads} km` : ""}`);
        if (val("vulnChildren") !== null) node(list, "li", `Children: ${val("vulnChildren")}%`);
        if (val("vulnElderly") !== null) node(list, "li", `Elderly population: ${val("vulnElderly")}%`);
        if (v.vulnDataYear || v.vulnDataSource) {
            node(list, "li", `Dataset: ${v.vulnDataSource || "Not specified"} ${v.vulnDataYear || ""}`);
        }
        box.appendChild(list);
        node(box, "small", "This is the locally saved assessment input for this exact State/District/City. Verify the source and year before relying on it.");
    }

    async function loadNearbyFacilities(location, coordinates, requestId) {
        const box = $("shelterPlanning");
        if (!box) return;
        box.textContent = "Searching nearby OpenStreetMap facilities for " + location.label + "...";

        const query = `[out:json][timeout:20];(node(around:15000,${coordinates.latitude},${coordinates.longitude})[amenity~"shelter|hospital|fire_station|community_centre"];way(around:15000,${coordinates.latitude},${coordinates.longitude})[amenity~"shelter|hospital|fire_station|community_centre"];);out center tags;`;
        // Public Overpass servers are community-run and may be overloaded.
        // Try independent global instances in sequence; never mark candidates as verified shelters.
        const overpassEndpoints = [
            "https://overpass.private.coffee/api/interpreter",
            "https://overpass-api.de/api/interpreter",
            "https://maps.vk.com/osm/tools/overpass/api/"
        ];
        let data = null;
        const endpointErrors = [];

        for (const endpoint of overpassEndpoints) {
            try {
                const response = await fetch(endpoint, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
                        "Accept": "application/json"
                    },
                    body: "data=" + encodeURIComponent(query)
                });
                if (!response.ok) {
                    endpointErrors.push(endpoint + " HTTP " + response.status);
                    continue;
                }
                const candidate = await response.json();
                if (!candidate || !Array.isArray(candidate.elements)) {
                    endpointErrors.push(endpoint + " returned an invalid response");
                    continue;
                }
                data = candidate;
                break;
            } catch (error) {
                endpointErrors.push(endpoint + ": " + (error.message || "request failed"));
            }
        }

        if (!data) {
            throw new Error(
                "All public OpenStreetMap facility-search endpoints are currently unavailable. " +
                endpointErrors.join("; ")
            );
        }
        if (requestId !== currentRequest || activeLocationKey !== location.key) return;

        const elements = Array.isArray(data.elements) ? data.elements : [];
        box.replaceChildren();
        node(box, "p", `Nearby mapped facilities within approximately 15 km of ${location.city}:`);
        if (!elements.length) {
            node(box, "p", "No matching facilities were found in OpenStreetMap for this area.");
        } else {
            const list = document.createElement("ul");
            elements.slice(0, 15).forEach(item => {
                const tags = item.tags || {};
                const type = tags.amenity || "facility";
                const name = tags.name || "Unnamed mapped facility";
                node(list, "li", `${name} — ${type.replace(/_/g, " ")}`);
            });
            box.appendChild(list);
        }
        node(box, "small", "OpenStreetMap candidate facilities only. These are NOT verified designated shelters, safe buildings or approved evacuation centres. Confirm with district administration before use.");
    }

    async function refreshLocationSpecificPanels(location, coordinates, requestId) {
        renderOfficialLinks(location);
        loadAssessmentForSelectedLocation();

        const tasks = [
            loadSevenDayForecast(location, coordinates, requestId),
            loadNearbyFacilities(location, coordinates, requestId)
        ];

        const results = await Promise.allSettled(tasks);
        if (requestId !== currentRequest || activeLocationKey !== location.key) return;

        results.forEach((result, index) => {
            if (result.status === "rejected") {
                const id = index === 0 ? "alertForecast" : "shelterPlanning";
                const label = index === 0 ? "7-day weather forecast" : "nearby mapped facilities";
                text(id, `${label} could not be loaded for ${location.label}: ${result.reason?.message || "service unavailable"}.`);
            }
        });
    }

    function renderIncidentHistory() {
        const box = $("incidentReportHistory");
        if (!box) return;
        box.replaceChildren();

        const reports = read(INCIDENT_KEY).filter(item =>
            !activeLocationKey || item.locationKey === activeLocationKey
        );

        if (!reports.length) {
            node(box, "p", activeLocationLabel
                ? `No incident reports saved for ${activeLocationLabel}.`
                : "Select a city to view its incident reports.");
            return;
        }

        node(box, "h4", `Incident reports for ${activeLocationLabel}`);
        reports.slice(0, 10).forEach(report => {
            const item = document.createElement("div");
            item.className = "incident-report-item";
            node(item, "strong", report.type || "Incident");
            node(item, "p", report.description || "");
            node(item, "small", report.date || "");
            node(item, "small", "Status: Submitted locally; not verified by authorities.");
            box.appendChild(item);
        });
    }

    const form = $("incidentReportForm");
    if (form) {
        form.addEventListener("submit", event => {
            event.preventDefault();
            const location = getSelectedLocation();
            const type = $("incidentType")?.value;
            const description = $("incidentDescription")?.value.trim();

            if (!location) {
                text("incidentReportStatus", "Please select State, District and City first.");
                return;
            }
            if (!type || !description) {
                text("incidentReportStatus", "Please complete all incident fields.");
                return;
            }

            const reports = read(INCIDENT_KEY);
            reports.unshift({
                type,
                description,
                location: location.label,
                locationKey: location.key,
                date: new Date().toLocaleString()
            });
            save(INCIDENT_KEY, reports.slice(0, 100));
            form.reset();
            text("incidentReportStatus", `Incident report saved locally for ${location.label}. It has not been verified by authorities.`);
            renderIncidentHistory();
        });
    }

    function renderNotificationHistory() {
        const box = $("notificationHistory");
        if (!box) return;
        box.replaceChildren();
        const items = read(NOTIFICATION_KEY);
        if (!items.length) {
            node(box, "p", "No notification history yet.");
            return;
        }
        items.slice(0, 10).forEach(item => node(box, "p", `${item.message} — ${item.date}`));
    }

    function recordNotification(message) {
        const history = read(NOTIFICATION_KEY);
        history.unshift({ message, date: new Date().toLocaleString() });
        save(NOTIFICATION_KEY, history.slice(0, 50));
        renderNotificationHistory();
    }

    const notificationButton = $("enableAlertNotifications");
    if (notificationButton) {
        notificationButton.addEventListener("click", async () => {
           if (typeof Notification === "undefined") {
           text("notificationStatus", "This browser does not support notifications.");
           return;
    }
            try {
                const permission = await Notification.requestPermission();
                text("notificationStatus", permission === "granted"
                    ? "Browser notifications enabled."
                    : "Notification permission was not granted.");
            } catch (_) {
                text("notificationStatus", "Could not enable browser notifications.");
            }
        });
    }

    document.addEventListener("climateRiskAlertsUpdated", event => {
        const detail = event.detail || {};
        if (detail.source !== "live-alert-refresh") return;

        const location = getSelectedLocation();
        if (!location || location.key !== activeLocationKey) return;
        if (detail.locationKey && detail.locationKey !== location.key) return;

        const result = detail.result;
        if (!result?.risks || !result?.overall) return;

        // If the main Alerts refresh had to geocode the city, use the
        // resolved coordinates sent with its result for weather/facility data.
        const eventLat = number(detail.latitude);
        const eventLon = number(detail.longitude);
        if (eventLat !== null && eventLon !== null) {
            const resolved = { latitude: eventLat, longitude: eventLon };
            const alreadyLoadedForSamePoint = latestCoordinates &&
                Math.abs(latestCoordinates.latitude - eventLat) < 0.0001 &&
                Math.abs(latestCoordinates.longitude - eventLon) < 0.0001;
            if (!alreadyLoadedForSamePoint) {
                latestCoordinates = resolved;
                const requestId = ++currentRequest;
                refreshLocationSpecificPanels(location, resolved, requestId);
            }
        }

        showHazards(result, location.label);
        saveAndRenderRiskHistory(result, location);

        const score = number(result.overall.risk_percent);
        if (score !== null && score >= 50) {
            const message = `High climate risk estimate for ${location.label}: ${fmt(score, 2)}%`;
            recordNotification(message);
            if (typeof Notification !== "undefined" && Notification.permission === "granted") {
                new Notification("ClimateRisk AI: High Risk Estimate", { body: message });
            }
        }
    });

    // Store the Vulnerability Analysis form values against the currently
    // selected State/District/City when the assessment button is used.
    const assessmentButton = $("runCommunityVulnerabilityAnalysis");
    if (assessmentButton) {
        assessmentButton.addEventListener("click", saveAssessmentForSelectedLocation, true);
    }

    ["stateSelect", "districtSelect", "citySelect"].forEach(id => {
        const field = $(id);
        if (field) field.addEventListener("change", syncLocation);
    });

    const refreshButton = $("refreshAlerts");
    if (refreshButton) {
        refreshButton.addEventListener("click", () => {
            const location = getSelectedLocation();
            if (!location) {
                syncLocation();
                return;
            }
            if (location.key !== activeLocationKey) syncLocation();
            const requestId = ++currentRequest;

            // The main script dispatches the ML result event after it gets the
            // backend response. Weather and mapped facilities load independently.
            const cityOption = $("citySelect")?.options[$("citySelect").selectedIndex];
            let coordinates = location.coordinates;
            if (!coordinates && cityOption) {
                const lat = number(cityOption.dataset.lat);
                const lon = number(cityOption.dataset.lon);
                if (lat !== null && lon !== null) coordinates = { latitude: lat, longitude: lon };
            }

            if (coordinates) {
                latestCoordinates = coordinates;
                refreshLocationSpecificPanels(location, coordinates, requestId);
            } else {
                text("alertForecast", `Coordinates are not available for ${location.label}. The climate risk refresh may resolve them, but weather/facility panels need coordinates.`);
                text("shelterPlanning", `Coordinates are not available for ${location.label}.`);
            }
        });
    }

    syncLocation();
    renderIncidentHistory();
    renderNotificationHistory();
    console.log("Location-aware Alerts module initialized.");
})();