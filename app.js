// Global state
let selectedImagePath = null;
let pywebviewReady = false;

// DOM Elements
const extensionInput = document.getElementById('extension-input');
const fileInput = document.getElementById('file-input');
const imageDropzone = document.getElementById('image-dropzone');
const browseBtn = document.getElementById('browse-btn');
const applyBtn = document.getElementById('apply-btn');
const removeImageBtn = document.getElementById('remove-image-btn');

const dropdownArrow = document.getElementById('dropdown-arrow');
const dropdownMenu = document.getElementById('dropdown-menu');
const dropdownItems = document.querySelectorAll('.dropdown-item');

const dropzoneEmptyState = document.getElementById('dropzone-empty-state');
const dropzonePreviewState = document.getElementById('dropzone-preview-state');
const imagePreview = document.getElementById('image-preview');
const previewFilename = document.getElementById('preview-filename');
const previewFileinfo = document.getElementById('preview-fileinfo');

const historyList = document.getElementById('history-list');
const historyEmptyState = document.getElementById('history-empty-state');
const toastContainer = document.getElementById('toast-container');
const globalLoader = document.getElementById('global-loader');
const loaderMessage = document.getElementById('loader-message');

// Wait for Python webview to be ready
window.addEventListener('pywebviewready', () => {
    pywebviewReady = true;
    console.log('pywebview backend API loaded successfully.');
    loadHistory();
});

// Event Listeners
document.addEventListener('DOMContentLoaded', () => {
    // Inputs & Validation
    extensionInput.addEventListener('input', validateForm);
    
    // File Selection Click
    browseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        selectFileViaBackend();
    });
    imageDropzone.addEventListener('click', (e) => {
        // Only trigger if clicking empty state or dropzone itself
        if (e.target === imageDropzone || dropzoneEmptyState.contains(e.target)) {
            selectFileViaBackend();
        }
    });

    // Drag & Drop events
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        imageDropzone.addEventListener(eventName, preventDefaults, false);
    });

    ['dragenter', 'dragover'].forEach(eventName => {
        imageDropzone.addEventListener(eventName, () => imageDropzone.classList.add('dragover'), false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
        imageDropzone.addEventListener(eventName, () => imageDropzone.classList.remove('dragover'), false);
    });

    imageDropzone.addEventListener('drop', handleDrop, false);

    // Remove Image
    removeImageBtn.addEventListener('click', (e) => {
        e.stopPropagation(); // Avoid triggering dropzone click
        clearImageSelection();
    });

    // Apply Button
    applyBtn.addEventListener('click', applyCustomIcon);

    // Toggle dropdown on arrow click
    dropdownArrow.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleDropdown();
    });

    // Toggle dropdown on input focus/click
    extensionInput.addEventListener('focus', () => {
        showDropdown();
        filterDropdownItems();
    });
    
    extensionInput.addEventListener('click', (e) => {
        e.stopPropagation();
        showDropdown();
    });

    // Filter items as user types
    extensionInput.addEventListener('input', () => {
        showDropdown();
        filterDropdownItems();
        validateForm();
    });

    // Handle item selection
    dropdownItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.stopPropagation();
            selectDropdownItem(item.dataset.value);
        });
    });

    // Close dropdown on outside click
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.custom-dropdown')) {
            hideDropdown();
        }
    });
});

// Helper Functions
function preventDefaults(e) {
    e.preventDefault();
    e.stopPropagation();
}

function validateForm() {
    let ext = extensionInput.value.trim();
    
    // Auto-prepend dot if missing, but only if they typed something
    if (ext && !ext.startsWith('.')) {
        ext = '.' + ext;
    }
    
    const isValidExt = ext.length >= 2 && ext.startsWith('.');
    const isImageSelected = selectedImagePath !== null;
    
    applyBtn.disabled = !(isValidExt && isImageSelected);
}

// Drag & Drop drop handler
function handleDrop(e) {
    const dt = e.dataTransfer;
    const files = dt.files;
    if (files.length > 0) {
        const file = files[0];
        
        // Verify it is an image
        if (!file.type.startsWith('image/')) {
            showToast('Errore', 'Si prega di trascinare solo file immagine.', 'error');
            return;
        }

        // Under pywebview/WebView2, dropped files have a .path property
        if (file.path) {
            setFileSelection(file.path, file.name, file);
        } else {
            // Fallback: use ObjectURL for preview, but we need backend to open file path.
            // If .path is missing, we inform user and open selector.
            showToast('Informazione', 'Utilizza il pulsante "Sfoglia i File" per selezionare l\'immagine.', 'info');
            selectFileViaBackend();
        }
    }
}

// Open native File Dialog via Python API
async function selectFileViaBackend() {
    if (!pywebviewReady) return;
    
    try {
        const path = await pywebview.api.select_image_file();
        if (path) {
            const filename = path.split('\\').pop();
            setFileSelection(path, filename);
        }
    } catch (err) {
        showToast('Errore', 'Impossibile aprire il selettore di file: ' + err, 'error');
    }
}

function setFileSelection(filePath, fileName, fileObject = null) {
    selectedImagePath = filePath;
    previewFilename.textContent = fileName;
    
    // Set preview image using the local file URL
    const formattedPath = 'file:///' + filePath.replace(/\\/g, '/');
    
    // If we have the HTML fileObject, we can use createObjectURL (faster preview)
    if (fileObject) {
        imagePreview.src = URL.createObjectURL(fileObject);
        previewFileinfo.textContent = `${fileObject.type.split('/')[1].toUpperCase()} • ${(fileObject.size / 1024).toFixed(1)} KB`;
    } else {
        imagePreview.src = formattedPath;
        previewFileinfo.textContent = `Immagine Locale`;
    }
    
    dropzoneEmptyState.classList.add('d-none');
    dropzonePreviewState.classList.remove('d-none');
    
    validateForm();
}

function clearImageSelection() {
    selectedImagePath = null;
    imagePreview.src = '';
    previewFilename.textContent = '';
    previewFileinfo.textContent = '';
    
    dropzonePreviewState.classList.add('d-none');
    dropzoneEmptyState.classList.remove('d-none');
    
    validateForm();
}

// Loading Spinner overlay
function showLoader(message) {
    loaderMessage.textContent = message;
    globalLoader.classList.remove('d-none');
}

function hideLoader() {
    globalLoader.classList.add('d-none');
}

// Toast Notifications
function showToast(title, desc, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    toast.innerHTML = `
        <div class="toast-content">
            <div class="toast-title">${title}</div>
            <div class="toast-desc">${desc}</div>
        </div>
        <button class="toast-close">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
        </button>
    `;
    
    toastContainer.appendChild(toast);
    
    // Close button event listener
    toast.querySelector('.toast-close').addEventListener('click', () => {
        toast.style.animation = 'toastOut 0.3s ease-in forwards';
        setTimeout(() => toast.remove(), 300);
    });
    
    // Auto-remove after 5 seconds
    setTimeout(() => {
        if (toast.parentNode) {
            toast.style.animation = 'toastOut 0.3s ease-in forwards';
            setTimeout(() => toast.remove(), 300);
        }
    }, 5000);
}

// Load and Render History
async function loadHistory() {
    if (!pywebviewReady) return;
    
    try {
        const items = await pywebview.api.get_customized_extensions();
        renderHistory(items);
    } catch (err) {
        console.error('Error loading history:', err);
    }
}

function renderHistory(items) {
    if (!items || items.length === 0) {
        historyEmptyState.classList.remove('d-none');
        historyList.classList.add('d-none');
        historyList.innerHTML = '';
        return;
    }
    
    historyEmptyState.classList.add('d-none');
    historyList.classList.remove('d-none');
    historyList.innerHTML = '';
    
    items.forEach(item => {
        const dateStr = new Date(item.date).toLocaleDateString('it-IT', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
        
        // Add cache buster to icon path to force refresh in UI if modified again
        const iconSrc = 'file:///' + item.ico_path.replace(/\\/g, '/') + '?t=' + new Date().getTime();
        
        const card = document.createElement('div');
        card.className = 'history-item';
        card.innerHTML = `
            <div class="item-left">
                <div class="item-icon-preview">
                    <img src="${iconSrc}" alt="${item.ext}" onerror="this.src='data:image/svg+xml;utf8,<svg xmlns=\\'http://www.w3.org/2000/svg\\' viewBox=\\'0 0 24 24\\' width=\\'24\\' height=\\'24\\' fill=\\'none\\' stroke=\\'%236b7280\\' stroke-width=\\'2\\'><rect x=\\'3\\' y=\\'3\\' width=\\'18\\' height=\\'18\\' rx=\\'2\\' ry=\\'2\\'/><line x1=\\'9\\' y1=\\'9\\' x2=\\'15\\' y2=\\'15\\'/></svg>'">
                </div>
                <div class="item-details">
                    <div class="item-ext">${item.ext}</div>
                    <div class="item-meta">Modificato il: ${dateStr}</div>
                </div>
            </div>
            <div class="item-right">
                <button class="btn-icon btn-danger restore-btn" data-ext="${item.ext}" title="Ripristina icona predefinita">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
                        <polyline points="16 3 21 8 16 13"/>
                        <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
                        <polyline points="8 21 3 16 8 11"/>
                    </svg>
                </button>
            </div>
        `;
        
        // Restore click listener
        card.querySelector('.restore-btn').addEventListener('click', () => {
            restoreDefaultIcon(item.ext);
        });
        
        historyList.appendChild(card);
    });
}

// Action Handlers
async function applyCustomIcon() {
    if (!pywebviewReady || !selectedImagePath) return;
    
    let ext = extensionInput.value.trim().lowerCase || extensionInput.value.trim().toLowerCase();
    if (!ext.startsWith('.')) {
        ext = '.' + ext;
    }
    
    showLoader(`Applicazione dell'icona per l'estensione ${ext} in corso...`);
    
    try {
        const result = await pywebview.api.apply_custom_icon(ext, selectedImagePath);
        if (result.success) {
            showToast('Successo', result.msg, 'success');
            clearImageSelection();
            extensionInput.value = '';
            await loadHistory();
        } else {
            showToast('Errore', result.msg, 'error');
        }
    } catch (err) {
        showToast('Errore', 'Impossibile applicare l\'icona: ' + err, 'error');
    } finally {
        hideLoader();
    }
}

async function restoreDefaultIcon(ext) {
    if (!pywebviewReady) return;
    
    showLoader(`Ripristino dell'icona originale per l'estensione ${ext} in corso...`);
    
    try {
        const result = await pywebview.api.restore_default_icon(ext);
        if (result.success) {
            showToast('Successo', result.msg, 'success');
            await loadHistory();
        } else {
            showToast('Errore', result.msg, 'error');
        }
    } catch (err) {
        showToast('Errore', 'Impossibile ripristinare l\'icona: ' + err, 'error');
    } finally {
        hideLoader();
    }
}

// Dropdown Helper Functions
function toggleDropdown() {
    dropdownMenu.classList.toggle('d-none');
}

function showDropdown() {
    dropdownMenu.classList.remove('d-none');
}

function hideDropdown() {
    dropdownMenu.classList.add('d-none');
}

function filterDropdownItems() {
    const filter = extensionInput.value.trim().toLowerCase();
    
    const menuChildren = Array.from(dropdownMenu.children);
    let currentTitle = null;
    let visibleItemsInSection = 0;
    let totalVisible = 0;
    
    menuChildren.forEach(child => {
        if (child.classList.contains('dropdown-section-title')) {
            // Hide the previous section title if it had no visible items
            if (currentTitle && visibleItemsInSection === 0) {
                currentTitle.classList.add('d-none');
            }
            
            currentTitle = child;
            currentTitle.classList.remove('d-none');
            visibleItemsInSection = 0;
        } else if (child.classList.contains('dropdown-item')) {
            const val = child.dataset.value.toLowerCase();
            if (val.includes(filter)) {
                child.classList.remove('d-none');
                visibleItemsInSection++;
                totalVisible++;
            } else {
                child.classList.add('d-none');
            }
        }
    });
    
    // Check the last section title
    if (currentTitle && visibleItemsInSection === 0) {
        currentTitle.classList.add('d-none');
    }
    
    // Hide menu if no items match
    if (totalVisible === 0) {
        hideDropdown();
    } else {
        showDropdown();
    }
}

function selectDropdownItem(value) {
    extensionInput.value = value;
    
    // Update selected class
    dropdownItems.forEach(item => {
        if (item.dataset.value === value) {
            item.classList.add('selected');
        } else {
            item.classList.remove('selected');
        }
    });
    
    hideDropdown();
    validateForm();
}
