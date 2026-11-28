window.addEventListener("DOMContentLoaded", initialiseerMaandmail);

const MAX_IMAGE_SOURCE_SIZE = 1200;
const MAX_IMAGE_DISPLAY_WIDTH = 600;
let pendingImageUpload = null;

window.addEventListener("beforeunload", function (event) {
    event.preventDefault();
    saveImagesToIndexedDB("auto").catch(error => console.error("Could not save images:", error));
    document.querySelectorAll(".uploaded-image").forEach(img => img.src = "");
    localStorage.setItem("closed_content", document.getElementById("content").innerHTML);
    loadImagesFromIndexedDB("auto").catch(error => console.error("Could not load images:", error));
});

async function initialiseerMaandmail() {

    // Fetch templates.html and load them into the DOM
    await loadTemplatesIntoDom();

    document.getElementById("image-input").addEventListener("change", handleImageUpload);

    // Locate buttons and content area
    let loadBtn = document.getElementById("load_content");
    let emergencyLoadBtn = document.getElementById("emergency_content");
    let saveBtn = document.getElementById("save_content");
    let content = document.getElementById("content");

    // Save current content to localStorage when save button is clicked
    saveBtn.addEventListener("click", async () => {
        if (window.confirm("Wil je de huidige inhoud opslaan? Dit overschrijft de huidige opgeslagen inhoud.")) {
            try {
                await saveImagesToIndexedDB("manual");
                document.querySelectorAll(".uploaded-image").forEach(img => img.src = "");
                localStorage.setItem("content", content.innerHTML);
                await loadImagesFromIndexedDB("manual");
            } catch (error) {
                console.error("Could not save images:", error);
                alert("De afbeeldingen konden niet worden opgeslagen.");
            }
        }
    });

    // Load saved content from localStorage when load button is clicked
    loadBtn.addEventListener("click", async () => {
        if (window.confirm("Wil je de opgeslagen maandmail inladen? Dit overschrijft de huidige inhoud.")) {
            const savedContent = localStorage.getItem("content");
            if (savedContent) {
                content.innerHTML = savedContent;
                bindRemoveButtons();
                try {
                    await loadImagesFromIndexedDB("manual");
                } catch (error) {
                    console.error("Could not load images:", error);
                    alert("De afbeeldingen konden niet worden geladen.");
                }
            }
        }
    });

    // Load content automatically saved on page close when emergency load button is clicked
    emergencyLoadBtn.addEventListener("click", async () => {
        if (window.confirm("Wil je de meest recente afgesloten pagina inladen? Dit overschrijft de huidige inhoud.")) {
            const emergencyContent = localStorage.getItem("closed_content");
            if (emergencyContent) {
                content.innerHTML = emergencyContent;
                bindRemoveButtons();
                try {
                    await loadImagesFromIndexedDB("auto");
                } catch (error) {
                    console.error("Could not load images:", error);
                    alert("De afbeeldingen konden niet worden geladen.");
                }
            }
        }
    });
    // Populate default blocks on page load
    // (1x opkomst, 1x activiteit SSN, 1x commissie mededeling, 1x bestuur mededeling, 1x overig, 1x verjaardag)
    populateMonthSelector();
    
    populateDefaultBlocks();
    
    automaticMonthDetection();
}

function populateMonthSelector() {
    const maandSelector = document.getElementById("maandSelector");
    let now = new Date();
    let currentMonth = now.getMonth(); // 0-indexed
    const maanden = [
        "Januari", "Februari", "Maart", "April", "Mei", "Juni",
        "Juli", "Augustus", "September", "Oktober", "November", "December"
    ];
    // Populate the dropdown with Months do they current month the three months before and three after. Take a new year into account (Append the year)
    for (let i = -3; i <= 3; i++) {
        let monthIndex = (currentMonth + i + 12) % 12;
        let year = now.getFullYear() + Math.floor((currentMonth + i) / 12);
        let option = document.createElement("option");
        option.value = `${monthIndex}-${year}`;
        option.textContent = `${maanden[monthIndex]} ${year}`;
        maandSelector.appendChild(option);
    }
    // set the current month as selected
    maandSelector.value = `${currentMonth}-${now.getFullYear()}`;

    maandSelector.addEventListener("change", automaticMonthDetection);

}

function getSelectedMonthAsDateObject() {
    const maandSelector = document.getElementById("maandSelector");
    const selectedMonthIndex = parseInt(maandSelector.value.split('-')[0], 10);
    const year = parseInt(maandSelector.value.split('-')[1], 10);
    return new Date(year, selectedMonthIndex, 1);
}
    



function automaticMonthDetection() {
    let monthElement = document.getElementById("maandMarker");
    let selectedMonth = getSelectedMonthAsDateObject();
    let month = selectedMonth.toLocaleString("nl-NL", { month: "long" });
    monthElement.innerHTML = "Maandmail " + month;
}

async function addActiviteitAutomatic() {
    const dialog = document.getElementById("automatic-activities-dialog");
    const list = document.getElementById("automatic-activities-list");
    const confirmButton = document.getElementById("automatic-activities-confirm");
    list.textContent = "Activiteiten ophalen...";
    confirmButton.disabled = true;
    dialog.showModal();

    let activiteiten;
    try {
        activiteiten = await haalActiviteitenHuidigeMaandOp();
    } catch (error) {
        console.error("Error fetching events:", error);
        alert("Er is een fout opgetreden bij het ophalen van de activiteiten.");
        dialog.close();
        return;
    }

    if (!activiteiten) {
        dialog.close();
        return;
    }
    if (activiteiten.length === 0) {
        list.textContent = "Geen activiteiten gevonden.";
        return;
    }

    list.replaceChildren();
    let dialogMonthMarker = document.getElementById("dialogMonthMarker");
    dialogMonthMarker.innerHTML = `Activiteiten opgehaald van <b>${getSelectedMonthAsDateObject().toLocaleString("nl-NL", { month: "long", year: "numeric" })}</b>`;
    activiteiten.forEach((activiteit, index) => {
        const row = document.createElement("div");
        row.className = "automatic-activity";

        const description = document.createElement("span");
        description.textContent = `${activiteit.titel} -- ${getActiviteitDatum(activiteit)}`;

        const select = document.createElement("select");
        select.dataset.index = index;
        select.setAttribute("aria-label", `Doel voor ${activiteit.titel}`);
        [["ssl", "Sleutelstam Activiteiten"], ["ssn", "Activiteiten van andere studentenstammen"], ["skip", "Niet toevoegen"]]
            .forEach(([value, label]) => select.add(new Option(label, value)));

        row.append(description, select);
        list.appendChild(row);
    });

    confirmButton.disabled = false;
    confirmButton.onclick = () => {
        document.querySelectorAll("#ssl-knoppen .remove-button").forEach(button => button.click());
        document.querySelectorAll("#ssn-knoppen .remove-button").forEach(button => button.click());

        list.querySelectorAll("select").forEach(select => {
            const activiteit = activiteiten[Number(select.dataset.index)];
            let clone;
            if (select.value === "ssl") {
                clone = addOpkomst(removeText = `Verwijder: ${getActiviteitDatum(activiteit)}`);
            } else if (select.value === "ssn") {
                clone = addActiviteitSSN(removeText = `Verwijder: ${getActiviteitDatum(activiteit)}`);
            } else {
                return;
            }

            const titelSelector = select.value === "ssl" ? "#opkomst-titel" : "#activiteit-titel";
            const datumSelector = select.value === "ssl" ? "#opkomst-datum" : "#activiteit-datum";
            clone.querySelector(titelSelector).textContent = activiteit.titel;
            clone.querySelector(datumSelector).textContent = getActiviteitDatum(activiteit);
        });
        dialog.close();
    };
}

function getActiviteitDatum(activiteit) {
    if (!activiteit.isHeleDag) {
        return `${activiteit.singleDateDesc} ${activiteit.tijd}`;
    }
    return activiteit.singleDay ? activiteit.singleDateDesc : activiteit.multiDateDesc;
}

async function haalActiviteitenHuidigeMaandOp() {
    const API_KEY = 'AIzaSyAMCRidISql-5TNZFlfJZ9KiqyjXtRjMu4';
    const CALENDAR_ID = 'studentensleutelstam@gmail.com';


    // 1. Bereken de start- en einddatum van de HUIDIGE maand
    const currentSelectedMonth = getSelectedMonthAsDateObject();

  // Eerste dag van de huidige maand (00:00:00)
    const eersteDag = new Date(currentSelectedMonth.getFullYear(), currentSelectedMonth.getMonth(), 1, 0, 0, 0);
    
    // Gebruik de eerste dag van de volgende maand als EXCLUSIEVE bovengrens.
    // Dit voorkomt timezone-randproblemen en is in lijn met de Calendar API (timeMax exclusief).
    const eersteDagVolgendeMaand = new Date(currentSelectedMonth.getFullYear(), currentSelectedMonth.getMonth() + 1, 1, 0, 0, 0);

    const timeMin = eersteDag.toISOString();
    const timeMax = eersteDagVolgendeMaand.toISOString();

    // 2. Bouw de Google Calendar API URL
    const url = new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(CALENDAR_ID)}/events`);
    url.searchParams.set('key', API_KEY);
    url.searchParams.set('timeMin', timeMin);
    url.searchParams.set('timeMax', timeMax);
    url.searchParams.set('singleEvents', 'true');
    url.searchParams.set('orderBy', 'startTime');
    url.searchParams.set('maxResults', '2500');


    // Wrap the get request in try catch block to handle potential errors

    
    const response = await fetch(url.toString());

    if (!response.ok) {
        console.error(`Error fetching events: ${response.status} ${response.statusText}`);
        alert("Er is een fout opgetreden bij het ophalen van de activiteiten.");
        return null;
    }
    
    const data = await response.json();
    const items = Array.isArray(data.items) ? data.items : [];
    
    // 3. Map de Google data naar een schoon, bruikbaar JSON-lijstje
    const opgeschoondeActiviteiten = items.map(event => {
     // Soms is een evenement een 'all-day event' (zonder tijd), dan gebruiken we event.start.date
    const isHeleDag = !event.start.dateTime;
    const startTijdstip = new Date(event.start.dateTime || event.start.date);
    const eindTijdstip = new Date(event.end.dateTime || event.end.date);
    const exactly24h = (eindTijdstip - startTijdstip) === 24 * 60 * 60 * 1000; // Check of het precies 24 uur is
    const moreThan24h = (eindTijdstip - startTijdstip) > 24 * 60 * 60 * 1000; // Check of het meer dan 24 uur is

    return {
        titel: event.summary || 'Geen titel',
        isHeleDag: isHeleDag,
        // Datum formatteren voor je HTML template (bijv. "14 november")
        singleDateDesc: startTijdstip.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' }),
        // Datum bereik formatteren (bijv. "14 t/m 15 november")
        multiDateDesc: startTijdstip.toLocaleDateString('nl-NL', { day: 'numeric'}) + " t/m " + eindTijdstip.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' }),
        // Tijd formatteren (bijv. "20:00")
        tijd: isHeleDag ? 'Hele dag' : startTijdstip.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }),
        // Ruwe datums voor het geval je er zelf nog mee wilt rekenen
        rawStart: startTijdstip,
        rawEnd: eindTijdstip,
        singleDay : exactly24h,
        multipleDay : moreThan24h,
    };
});

    return opgeschoondeActiviteiten;

}



async function loadTemplatesIntoDom() {
    const response = await fetch("templates.html", { cache: "no-store" });
    const html = await response.text();
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const templates = parsed.querySelectorAll("template[id]");

    templates.forEach((template) => {
        const existing = document.getElementById(template.id);
        if (existing) {
            existing.remove();
        }
        document.body.appendChild(template);
    });
}



function bindRemoveButtons() {
    document.querySelectorAll(".remove-button").forEach((button) => {
        button.onclick = function () {
            removeAllWithId(button);
        };
    });
}

function populateDefaultBlocks() {
    addOpkomst();
    addActiviteitSSN();
    addCommissieMededeling();
    addBestuurMededeling();
    addOverig();
    addVerjaardag();
}



function copyMaandmail() {
    let maandmail = document.getElementById("maandmail");
    let selection = window.getSelection();
    let range = document.createRange();
    range.selectNodeContents(maandmail);
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand("copy");
    selection.removeAllRanges();
    alert("Maandmail is gekopieerd. Je kan hem nu plakken in Gmail met Ctrl+V.");
}

function addTemplate(id, template, element_dest) {
    let htmlTemplate = document.getElementById(template);
    let dest = document.getElementById(element_dest);
    let clone = htmlTemplate.content.cloneNode(true);
    clone.firstElementChild.dataset.id = id;
    clone.firstElementChild.id = id; // Assign the unique ID to the clone
    dest.appendChild(clone);
}

function addRemoveButton(id, button_dest, button_text) {
    let button = document.createElement("button");
    button.type = "button";
    button.classList.add("remove-button");
    button.dataset.id = id;
    button.innerHTML = button_text;
    button.onclick = function () { removeAllWithId(button); };
    document.getElementById(button_dest).appendChild(button);
}

function removeAllWithId(element) {
    document.querySelectorAll(`[data-id="${element.dataset.id}"]`).forEach(e => e.remove());
}


function openImagesDatabase(databaseName) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(databaseName);
        request.onerror = () => reject(request.error);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains("images")) {
                db.createObjectStore("images", { keyPath: "id" });
            }
        };
        request.onsuccess = () => {
            const db = request.result;
            if (db.objectStoreNames.contains("images")) {
                resolve(db);
                return;
            }

            const version = db.version + 1;
            db.close();
            const upgradeRequest = indexedDB.open(databaseName, version);
            upgradeRequest.onerror = () => reject(upgradeRequest.error);
            upgradeRequest.onblocked = () => reject(new Error(`Upgrade blocked for database: ${databaseName}`));
            upgradeRequest.onupgradeneeded = () => {
                const upgradedDb = upgradeRequest.result;
                if (!upgradedDb.objectStoreNames.contains("images")) {
                    upgradedDb.createObjectStore("images", { keyPath: "id" });
                }
            };
            upgradeRequest.onsuccess = () => {
                const upgradedDb = upgradeRequest.result;
                if (!upgradedDb.objectStoreNames.contains("images")) {
                    upgradedDb.close();
                    reject(new Error(`Could not create images store for database: ${databaseName}`));
                    return;
                }
                resolve(upgradedDb);
            };
        };
    });
}

async function saveImagesToIndexedDB(saveLocation = "manual") {
    const images = Array.from(document.querySelectorAll(".uploaded-image"), img => ({
        id: img.dataset.id,
        src: img.src
    }));
    const db = await openImagesDatabase(saveLocation);

    return new Promise((resolve, reject) => {
        let transaction;
        try {
            transaction = db.transaction("images", "readwrite");
            const store = transaction.objectStore("images");
            store.clear();
            for (const image of images) {
                store.put(image);
            }
        } catch (error) {
            db.close();
            reject(error);
            return;
        }

        transaction.oncomplete = () => {
            db.close();
            resolve();
        };
        transaction.onerror = () => {
            db.close();
            reject(transaction.error || new Error("Could not save images"));
        };
        transaction.onabort = () => {
            db.close();
            reject(transaction.error || new Error("Image database transaction aborted"));
        };
    });
}

function loadImagesFromIndexedDB(saveLocation = "manual") {
    return openImagesDatabase(saveLocation).then(db => new Promise((resolve, reject) => {
        let transaction;
        let getImagesRequest;
        try {
            transaction = db.transaction("images", "readonly");
            getImagesRequest = transaction.objectStore("images").getAll();
        } catch (error) {
            db.close();
            reject(error);
            return;
        }

        getImagesRequest.onsuccess = () => {
            const images = getImagesRequest.result;
            const imagesById = new Map(images.map(image => [image.id, image.src]));

            for (const img of document.querySelectorAll(".uploaded-image")) {
                const src = imagesById.get(img.dataset.id);
                if (src) img.src = src;
            }

            db.close();
            resolve(images);
        };
        getImagesRequest.onerror = () => {
            db.close();
            reject(getImagesRequest.error || new Error("Could not load images"));
        };
        transaction.onabort = () => {
            db.close();
            reject(transaction.error || new Error("Image database transaction aborted"));
        };
    }));
}

function addImage() {
    let imgInsertSelector = document.getElementById("imgInsertLocationSelector");
    element_dest = imgInsertSelector.value;
    pendingImageUpload = {
        id: crypto.randomUUID(),
        element_dest
    };

    const input = document.getElementById("image-input");
    input.value = "";
    input.click();
}

function handleImageUpload(event) {
    const input = event.target;
    const upload = pendingImageUpload;
    const file = input.files[0];
    pendingImageUpload = null;
    input.value = "";

    if (!upload || !file) {
        return;
    }

    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
        URL.revokeObjectURL(objectUrl);

        const scale = Math.min(1, MAX_IMAGE_SOURCE_SIZE / Math.max(image.naturalWidth, image.naturalHeight));
        const width = Math.max(1, Math.round(image.naturalWidth * scale));
        const height = Math.max(1, Math.round(image.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) {
            alert("De afbeelding kon niet worden verwerkt.");
            return;
        }
        context.drawImage(image, 0, 0, width, height);

        const img = document.createElement("img");
        img.id = upload.id;
        img.dataset.id = upload.id;
        img.classList.add("uploaded-image");
        img.src = canvas.toDataURL("image/png");
        img.alt = file.name;
        img.width = Math.min(width, MAX_IMAGE_DISPLAY_WIDTH);
        img.style.maxWidth = "100%";
        img.style.height = "auto";
        document.getElementById(upload.element_dest).appendChild(img);
        addRemoveButton(upload.id, "img-knoppen", `Verwijder ${upload.element_dest} - ${file.name}`);
    };
    image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        alert("De afbeelding kon niet worden geladen.");
    };
    image.src = objectUrl;
}

function addOpkomst(removeText = "Opkomst verwijderen") {
    let id = crypto.randomUUID();
    addTemplate(id, "opkomst-template", "ssl-activiteiten");
    addRemoveButton(id, "ssl-knoppen", removeText);
    return document.getElementById(id); // Return the clone for further manipulation if needed
}

function addBorrel() {
    let id = crypto.randomUUID();
    addTemplate(id, "borrel-template", "ssl-activiteiten");
    addRemoveButton(id, "ssl-knoppen", "Borrel verwijderen");
}

function addActiviteitSSL() {
    let id = crypto.randomUUID();
    addTemplate(id, "activiteit-template", "ssl-activiteiten");
    addRemoveButton(id, "ssl-knoppen", "Activiteit verwijderen");
}

function addActiviteitSSN(removeText = "Activiteit verwijderen") {
    let id = crypto.randomUUID();
    addTemplate(id, "activiteit-template", "ssn-activiteiten");
    addRemoveButton(id, "ssn-knoppen", removeText);
    return document.getElementById(id);
}

function addCommissieMededeling() {
    let id = crypto.randomUUID();
    addTemplate(id, "mededeling-template", "commissie-mededelingen");
    addRemoveButton(id, "com-knoppen", "Mededeling verwijderen");
}

function addBestuurMededeling() {
    let id = crypto.randomUUID();
    addTemplate(id, "mededeling-template", "bestuur-mededelingen");
    addRemoveButton(id, "bes-knoppen", "Mededeling verwijderen");
}

function addVerjaardag() {
    let id = crypto.randomUUID();
    addTemplate(id, "verjaardag-template", "verjaardagen");
    addRemoveButton(id, "ver-knoppen", "Verjaardag verwijderen");
    let verjaardagObject = document.getElementById(id);
    let currentSelectedMonth = getSelectedMonthAsDateObject();
    let monthNumeric = currentSelectedMonth.toLocaleString("nl-NL", { month: "numeric" });
    verjaardagObject.querySelector('.verjaardagObj').textContent = `xx-${monthNumeric}`;
    return document.getElementById(id); // Return the clone for further manipulation if needed
}

function addOverig() {
    let id = crypto.randomUUID();
    addTemplate(id, "templateOverig", "overig-mededelingen");
    addRemoveButton(id, "ovr-knoppen", "Sectie overig verwijderen");
}
