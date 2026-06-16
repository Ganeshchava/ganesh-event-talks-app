// Application State
let releaseNotes = []; // raw entries from feed
let parsedItems = [];  // parsed and split release note items
let activeCategoryFilter = 'all';
let searchQuery = '';
let selectedItemForTweet = null;
let activeTweetTemplate = 'standard';

// DOM Elements
const elements = {
    refreshBtn: document.getElementById('refreshBtn'),
    refreshIcon: document.getElementById('refreshIcon'),
    statusText: document.getElementById('statusText'),
    syncStatus: document.getElementById('syncStatus'),
    
    searchInput: document.getElementById('searchInput'),
    clearSearchBtn: document.getElementById('clearSearchBtn'),
    categoryFilters: document.getElementById('categoryFilters'),
    
    totalUpdatesCount: document.getElementById('totalUpdatesCount'),
    featuresCount: document.getElementById('featuresCount'),
    
    loadingState: document.getElementById('loadingState'),
    errorState: document.getElementById('errorState'),
    errorMessage: document.getElementById('errorMessage'),
    emptyState: document.getElementById('emptyState'),
    timelineContainer: document.getElementById('timelineContainer'),
    
    retryBtn: document.getElementById('retryBtn'),
    resetFiltersBtn: document.getElementById('resetFiltersBtn'),
    
    // Tweet Drawer
    tweetDrawer: document.getElementById('tweetDrawer'),
    drawerOverlay: document.getElementById('drawerOverlay'),
    closeDrawerBtn: document.getElementById('closeDrawerBtn'),
    previewBadge: document.getElementById('previewBadge'),
    previewDate: document.getElementById('previewDate'),
    previewSnippet: document.getElementById('previewSnippet'),
    tweetTextarea: document.getElementById('tweetTextarea'),
    charCount: document.getElementById('charCount'),
    xPostContent: document.getElementById('xPostContent'),
    publishTweetBtn: document.getElementById('publishTweetBtn'),
    cancelTweetBtn: document.getElementById('cancelTweetBtn'),
    templateChips: document.querySelectorAll('.template-chips .chip'),
    
    toastContainer: document.getElementById('toastContainer')
};

// Category mapping helper
const categoryMeta = {
    all: { label: 'All Updates', class: 'cat-general' },
    feature: { label: 'Features', class: 'cat-feature' },
    issue: { label: 'Issues & Fixes', class: 'cat-issue' },
    changed: { label: 'Changes', class: 'cat-changed' },
    deprecated: { label: 'Deprecations', class: 'cat-deprecated' },
    general: { label: 'General', class: 'cat-general' }
};

// Initialize Application
document.addEventListener('DOMContentLoaded', () => {
    fetchReleaseNotes();
    setupEventListeners();
});

// Setup Event Listeners
function setupEventListeners() {
    elements.refreshBtn.addEventListener('click', () => fetchReleaseNotes(true));
    elements.retryBtn.addEventListener('click', () => fetchReleaseNotes(true));
    elements.resetFiltersBtn.addEventListener('click', resetFilters);
    
    // Search inputs
    elements.searchInput.addEventListener('input', handleSearchInput);
    elements.clearSearchBtn.addEventListener('click', clearSearch);
    
    // Drawer close events
    elements.closeDrawerBtn.addEventListener('click', closeTweetDrawer);
    elements.drawerOverlay.addEventListener('click', closeTweetDrawer);
    elements.cancelTweetBtn.addEventListener('click', closeTweetDrawer);
    
    // Tweet actions
    elements.tweetTextarea.addEventListener('input', handleTweetTextChange);
    elements.publishTweetBtn.addEventListener('click', publishTweet);
    
    // Template chips
    elements.templateChips.forEach(chip => {
        chip.addEventListener('click', (e) => {
            elements.templateChips.forEach(c => c.classList.remove('active'));
            e.target.classList.add('active');
            activeTweetTemplate = e.target.dataset.template;
            updateTweetComposerText();
        });
    });
}

// Fetch Release Notes
async function fetchReleaseNotes(force = false) {
    showLoading();
    
    // Add spinning class
    elements.refreshIcon.classList.add('spinning');
    elements.refreshBtn.disabled = true;
    
    try {
        const url = `/api/release-notes${force ? '?force=true' : ''}`;
        const response = await fetch(url);
        const data = await response.json();
        
        if (!response.ok || !data.success) {
            throw new Error(data.message || data.error || 'Failed to fetch release notes.');
        }
        
        releaseNotes = data.entries;
        processReleaseNotes();
        renderSidebarFilters();
        renderTimeline();
        updateSyncStatus(data.source, data.last_updated);
        
        if (force) {
            showToast('Release notes synced successfully!', 'success');
        }
    } catch (error) {
        console.error('Error fetching release notes:', error);
        showError(error.message);
        showToast('Failed to fetch updates.', 'error');
    } finally {
        elements.refreshIcon.classList.remove('spinning');
        elements.refreshBtn.disabled = false;
    }
}

// Process Raw Entries into Structured Items
function processReleaseNotes() {
    parsedItems = [];
    
    releaseNotes.forEach(entry => {
        const parser = new DOMParser();
        const doc = parser.parseFromString(entry.content, 'text/html');
        const children = Array.from(doc.body.children);
        
        let currentCategory = 'General';
        let currentElements = [];
        
        // Helper to push gathered item
        const pushItem = (category, elementsList) => {
            if (elementsList.length === 0) return;
            
            const html = elementsList.map(el => el.outerHTML).join('');
            // Create nice clean text by replacing elements with text representation
            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = html;
            const text = tempDiv.textContent.replace(/\s+/g, ' ').trim();
            
            parsedItems.push({
                date: entry.title,
                link: entry.link,
                id: entry.id + '-' + category.toLowerCase().replace(/[^a-z0-9]/g, '-'),
                category: category,
                normalizedCategory: normalizeCategory(category),
                html: html,
                text: text
            });
        };
        
        children.forEach(child => {
            if (child.tagName.toLowerCase() === 'h3') {
                pushItem(currentCategory, currentElements);
                currentCategory = child.textContent.trim();
                currentElements = [];
            } else {
                currentElements.push(child);
            }
        });
        
        // Push remaining
        pushItem(currentCategory, currentElements);
        
        // Fallback for feeds without h3 tags
        if (parsedItems.length === 0 && entry.content.trim().length > 0) {
            parsedItems.push({
                date: entry.title,
                link: entry.link,
                id: entry.id + '-general',
                category: 'General',
                normalizedCategory: 'general',
                html: entry.content,
                text: doc.body.textContent.replace(/\s+/g, ' ').trim()
            });
        }
    });
}

// Normalize Category String to Category Code
function normalizeCategory(category) {
    const cat = category.toLowerCase();
    if (cat.includes('feature')) return 'feature';
    if (cat.includes('issue') || cat.includes('fix')) return 'issue';
    if (cat.includes('change')) return 'changed';
    if (cat.includes('deprecat')) return 'deprecated';
    return 'general';
}

// Render Sidebar Filter Buttons with Counts
function renderSidebarFilters() {
    // Count items per category code
    const counts = {
        all: parsedItems.length,
        feature: 0,
        issue: 0,
        changed: 0,
        deprecated: 0,
        general: 0
    };
    
    parsedItems.forEach(item => {
        counts[item.normalizedCategory] = (counts[item.normalizedCategory] || 0) + 1;
    });
    
    // Update Stat Cards
    elements.totalUpdatesCount.textContent = counts.all;
    elements.featuresCount.textContent = counts.feature;
    
    // Generate filter buttons HTML
    elements.categoryFilters.innerHTML = '';
    
    Object.keys(categoryMeta).forEach(key => {
        const meta = categoryMeta[key];
        const count = counts[key];
        
        const btn = document.createElement('button');
        btn.className = `filter-btn ${activeCategoryFilter === key ? 'active' : ''}`;
        btn.dataset.category = key;
        
        btn.innerHTML = `
            <span><span class="status-dot ${getDotColorClass(key)}"></span> ${meta.label}</span>
            <span class="filter-badge">${count}</span>
        `;
        
        btn.addEventListener('click', () => {
            document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            activeCategoryFilter = key;
            renderTimeline();
        });
        
        elements.categoryFilters.appendChild(btn);
    });
}

function getDotColorClass(categoryKey) {
    if (categoryKey === 'feature') return 'green';
    if (categoryKey === 'issue') return 'red';
    if (categoryKey === 'changed') return 'yellow';
    if (categoryKey === 'deprecated') return 'yellow'; // yellow-purple range
    return 'status-text';
}

// Filter and Render Timeline
function renderTimeline() {
    const filtered = parsedItems.filter(item => {
        // Filter by category
        if (activeCategoryFilter !== 'all' && item.normalizedCategory !== activeCategoryFilter) {
            return false;
        }
        
        // Filter by search text
        if (searchQuery) {
            const query = searchQuery.toLowerCase();
            const textMatch = item.text.toLowerCase().includes(query);
            const categoryMatch = item.category.toLowerCase().includes(query);
            const dateMatch = item.date.toLowerCase().includes(query);
            return textMatch || categoryMatch || dateMatch;
        }
        
        return true;
    });
    
    if (filtered.length === 0) {
        showEmpty();
        return;
    }
    
    // Group filtered items by date
    const groups = {};
    filtered.forEach(item => {
        if (!groups[item.date]) {
            groups[item.date] = [];
        }
        groups[item.date].push(item);
    });
    
    elements.timelineContainer.innerHTML = '';
    
    // Sort dates or process in order (since feed is sorted chronologically, keep order)
    Object.keys(groups).forEach(date => {
        const groupItems = groups[date];
        const groupEl = document.createElement('div');
        groupEl.className = 'timeline-group';
        
        // Date Header
        const headerEl = document.createElement('div');
        headerEl.className = 'timeline-date-header';
        headerEl.innerHTML = `
            <div class="timeline-dot"><i class="fa-regular fa-calendar"></i></div>
            <h2>${date}</h2>
        `;
        groupEl.appendChild(headerEl);
        
        // Items Container
        const itemsContainer = document.createElement('div');
        itemsContainer.className = 'timeline-items';
        
        groupItems.forEach(item => {
            const cardEl = document.createElement('article');
            cardEl.className = `update-card ${categoryMeta[item.normalizedCategory].class}`;
            cardEl.dataset.id = item.id;
            
            cardEl.innerHTML = `
                <div class="update-card-header">
                    <span class="badge">${item.category}</span>
                    <button class="tweet-btn-trigger" title="Compose Tweet about this update">
                        <i class="fa-brands fa-x-twitter"></i>
                    </button>
                </div>
                <div class="release-note-body">
                    ${item.html}
                </div>
            `;
            
            // Tweet trigger event
            cardEl.querySelector('.tweet-btn-trigger').addEventListener('click', (e) => {
                e.stopPropagation();
                openTweetDrawer(item);
            });
            
            itemsContainer.appendChild(cardEl);
        });
        
        groupEl.appendChild(itemsContainer);
        elements.timelineContainer.appendChild(groupEl);
    });
    
    showTimeline();
}

// Search Inputs
function handleSearchInput(e) {
    searchQuery = e.target.value;
    
    if (searchQuery.trim().length > 0) {
        elements.clearSearchBtn.style.display = 'block';
    } else {
        elements.clearSearchBtn.style.display = 'none';
    }
    
    renderTimeline();
}

function clearSearch() {
    elements.searchInput.value = '';
    searchQuery = '';
    elements.clearSearchBtn.style.display = 'none';
    renderTimeline();
}

function resetFilters() {
    clearSearch();
    activeCategoryFilter = 'all';
    renderSidebarFilters();
    renderTimeline();
}

// Tweet Drawer Logic
function openTweetDrawer(item) {
    selectedItemForTweet = item;
    
    // Update preview details
    elements.previewBadge.textContent = item.category;
    elements.previewBadge.className = `preview-badge badge ${categoryMeta[item.normalizedCategory].class}`;
    elements.previewDate.textContent = item.date;
    elements.previewSnippet.textContent = item.text;
    
    // Set active template
    elements.templateChips.forEach(chip => {
        if (chip.dataset.template === activeTweetTemplate) {
            chip.classList.add('active');
        } else {
            chip.classList.remove('active');
        }
    });
    
    updateTweetComposerText();
    
    // Open Drawer
    elements.tweetDrawer.classList.add('open');
    elements.drawerOverlay.classList.add('open');
}

function closeTweetDrawer() {
    elements.tweetDrawer.classList.remove('open');
    elements.drawerOverlay.classList.remove('open');
    selectedItemForTweet = null;
}

// Auto generate smart tweet and load into editor
function updateTweetComposerText() {
    if (!selectedItemForTweet) return;
    
    const tweetText = generateSmartTweet(
        activeTweetTemplate,
        selectedItemForTweet.category,
        selectedItemForTweet.date,
        selectedItemForTweet.text,
        selectedItemForTweet.link
    );
    
    elements.tweetTextarea.value = tweetText;
    updateTweetStats(tweetText);
}

// Calculate tweet preview details
function generateSmartTweet(templateName, category, date, text, link) {
    let icon = "📢";
    const catLower = category.toLowerCase();
    if (catLower.includes("feature")) icon = "🚀";
    else if (catLower.includes("issue") || catLower.includes("fix")) icon = "🛠️";
    else if (catLower.includes("deprecat")) icon = "⚠️";
    
    let cleanText = text.replace(/\s+/g, ' ').trim();
    
    // Format link nicely (strip anchor for clean view or keep it)
    const buildTweet = (txt) => {
        if (templateName === 'hype') {
            return `🔥 New BigQuery update is here!\n\n📅 ${date} - ${category}:\n${txt}\n\nCheck it out: ${link}\n#GCP #BigQuery #Cloud`;
        } else if (templateName === 'technical') {
            return `🛠️ BigQuery Dev Alert:\n\n${txt}\n\n👉 Release notes: ${link}\n#BigQuery #DataEngineering #GCP`;
        } else {
            return `${icon} BigQuery ${category} (${date}):\n${txt}\n\nRead more: ${link}\n#BigQuery #GoogleCloud #GCP`;
        }
    };
    
    let tweet = buildTweet(cleanText);
    if (tweet.length <= 280) {
        return tweet;
    }
    
    // Truncate cleanText if too long
    const emptyTweet = buildTweet("");
    const availableChars = 280 - emptyTweet.length - 3; // 3 for "..."
    if (availableChars > 0 && cleanText.length > availableChars) {
        cleanText = cleanText.substring(0, availableChars).trim() + "...";
    }
    
    return buildTweet(cleanText);
}

function handleTweetTextChange(e) {
    updateTweetStats(e.target.value);
}

function updateTweetStats(text) {
    const len = text.length;
    elements.charCount.textContent = len;
    
    // Color code character count
    elements.charCount.className = '';
    if (len > 280) {
        elements.charCount.classList.add('danger');
        elements.publishTweetBtn.disabled = true;
    } else if (len > 250) {
        elements.charCount.classList.add('warning');
        elements.publishTweetBtn.disabled = false;
    } else {
        elements.publishTweetBtn.disabled = false;
    }
    
    // Live X preview formatting
    // Render text with styled hashtags and links
    let formattedText = escapeHtml(text)
        .replace(/(https?:\/\/[^\s]+)/g, '<span style="color: var(--color-twitter); cursor: pointer;">$1</span>')
        .replace(/(#[a-zA-Z0-9_]+)/g, '<span style="color: var(--color-twitter); cursor: pointer;">$1</span>');
    
    elements.xPostContent.innerHTML = formattedText;
}

function escapeHtml(text) {
    const map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, function(m) { return map[m]; });
}

// Publish Tweet via Twitter Web Intent
function publishTweet() {
    const tweetText = elements.tweetTextarea.value;
    if (tweetText.length > 280) {
        showToast('Tweet content exceeds the 280 character limit.', 'error');
        return;
    }
    
    const intentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(tweetText)}`;
    
    showToast('Redirecting to X...', 'info');
    window.open(intentUrl, '_blank', 'noopener,noreferrer');
    
    closeTweetDrawer();
}

// Sync Status Header Update
function updateSyncStatus(source, timeString) {
    elements.syncStatus.className = 'sync-status';
    
    if (source === 'cache') {
        elements.syncStatus.classList.add('yellow');
        elements.statusText.textContent = `Cached at ${timeString}`;
    } else if (source === 'fresh') {
        elements.syncStatus.classList.add('green');
        elements.statusText.textContent = `Synced: ${timeString}`;
    } else {
        elements.syncStatus.classList.add('yellow');
        elements.statusText.textContent = `Offline fallback (${timeString})`;
    }
}

// View state switchers
function showLoading() {
    elements.loadingState.style.display = 'flex';
    elements.errorState.style.display = 'none';
    elements.emptyState.style.display = 'none';
    elements.timelineContainer.style.display = 'none';
}

function showTimeline() {
    elements.loadingState.style.display = 'none';
    elements.errorState.style.display = 'none';
    elements.emptyState.style.display = 'none';
    elements.timelineContainer.style.display = 'block';
}

function showError(message) {
    elements.loadingState.style.display = 'none';
    elements.errorState.style.display = 'flex';
    elements.emptyState.style.display = 'none';
    elements.timelineContainer.style.display = 'none';
    elements.errorMessage.textContent = message || 'An error occurred while loading content.';
}

function showEmpty() {
    elements.loadingState.style.display = 'none';
    elements.errorState.style.display = 'none';
    elements.emptyState.style.display = 'flex';
    elements.timelineContainer.style.display = 'none';
}

// Toast notification helper
function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    let iconClass = 'fa-circle-info';
    if (type === 'success') iconClass = 'fa-circle-check';
    if (type === 'error') iconClass = 'fa-circle-exclamation';
    
    toast.innerHTML = `
        <i class="fa-solid ${iconClass}"></i>
        <span>${message}</span>
    `;
    
    elements.toastContainer.appendChild(toast);
    
    // Trigger transition
    setTimeout(() => toast.classList.add('show'), 10);
    
    // Remove toast after 4s
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}
