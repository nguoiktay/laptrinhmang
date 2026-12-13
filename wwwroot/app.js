const $ = id => document.getElementById(id);

let token = localStorage.getItem('token');
let me = JSON.parse(localStorage.getItem('me') || 'null');
let connection = null;
let conversations = [];
let users = [];
let currentId = null;
let messages = [];
let hasMore = false;
let loadingMore = false;
let stopTypingTimer = null;
let toastTimer = null;
let searchTimer = null;
let authMode = 'login';
let sidebarTab = 'conversations';
let selectedFile = null;
let editingMessage = null;
let openReactFor = null;
let pushSubscribed = false;
let draftAvatarUrl = null;

const onlineUsers = new Set();
const typingUsers = new Set();
const pending = new Map();
const avatarColors = ['#2563eb', '#0891b2', '#059669', '#d97706', '#dc2626', '#7c3aed', '#db2777', '#4f46e5'];
const emojis = ['😀', '😂', '😍', '🥰', '😎', '🤔', '😭', '😡', '👍', '👎', '❤️', '🔥', '🎉', '🙏', '👏', '🤝', '👌', '✨', '💯', '🚀', '☕', '✅', '⚡', '😴'];
const quickReactions = ['👍', '❤️', '😂', '😮', '😢'];
const chatThemes = [
    { id: '', nameKey: 'themeDefault', preview: 'linear-gradient(135deg, #eef2f8, #d8e2f3)' },
    { id: 'messenger', nameKey: 'themeMessenger', preview: 'linear-gradient(135deg, #0084ff, #7c3aed)' },
    { id: 'sunset', nameKey: 'themeSunset', preview: 'linear-gradient(135deg, #ff512f, #f59e0b)' },
    { id: 'love', nameKey: 'themeLove', preview: 'linear-gradient(135deg, #f43f5e, #ec4899)' },
    { id: 'aurora', nameKey: 'themeAurora', preview: 'linear-gradient(135deg, #10b981, #06b6d4)' },
    { id: 'ocean', nameKey: 'themeOcean', preview: 'linear-gradient(135deg, #0ea5e9, #2563eb)' },
    { id: 'peach', nameKey: 'themePeach', preview: 'linear-gradient(135deg, #fbbf24, #ea580c)' },
    { id: 'galaxy', nameKey: 'themeGalaxy', preview: 'linear-gradient(135deg, #1e1b4b, #9333ea)' }
];

function dateLocale() {
    return currentLang === 'en' ? 'en-US' : 'vi-VN';
}

function el(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text != null) element.textContent = text;
    return element;
}

function showError(message) {
    $('toast').textContent = translateServerText(message);
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').hidden = true, 4000);
}

window.addEventListener('unhandledrejection', event => showError(event.reason?.message || t('genericError')));

async function api(method, url, body) {
    const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: body ? JSON.stringify(body) : undefined
    });
    if (response.status === 401) return leave();

    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(translateServerText(data?.error) || t('genericError'));
    return data;
}

async function uploadFile(file) {
    const form = new FormData();
    form.append('file', file);

    const response = await fetch('/api/files', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
        body: form
    });
    if (response.status === 401) return leave();

    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(translateServerText(data?.error) || t('uploadError'));
    return data;
}

function newId() {
    return crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2);
}

function currentConversation() {
    return conversations.find(c => c.id === currentId);
}

function otherMember(conversation) {
    return conversation.members.find(m => m.userId !== me.id);
}

function conversationName(conversation) {
    return conversation.type === 'Group' ? conversation.name : (otherMember(conversation)?.displayName || t('conversationFallback'));
}

function memberName(conversation, userId) {
    return conversation?.members.find(m => m.userId === userId)?.displayName || t('userFallback');
}

function lastMessageId() {
    return messages.findLast(m => m.id)?.id ?? 0;
}

function colorFor(name) {
    let sum = 0;
    for (const ch of name || '?') sum += ch.charCodeAt(0);
    return avatarColors[sum % avatarColors.length];
}

function initials(name) {
    const parts = (name || '?').trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return (parts[0][0] || '?').toUpperCase();
}

function setAvatar(node, name, isGroup, isOnline, avatarUrl) {
    node.classList.toggle('group', !!isGroup);
    node.replaceChildren();
    if (!isGroup && avatarUrl && avatarUrl.startsWith('/uploads/')) {
        node.style.background = '';
        const img = el('img', 'avatar-img');
        img.src = avatarUrl;
        img.alt = name || '';
        node.append(img);
    } else {
        node.style.background = isGroup ? '' : colorFor(name);
        node.textContent = isGroup ? '👥' : initials(name);
    }
    if (isOnline) node.append(el('span', 'status-dot'));
}

function makeAvatar(name, isGroup, isOnline, small, avatarUrl) {
    const node = el('div', 'avatar' + (small ? ' small' : ''));
    setAvatar(node, name, isGroup, isOnline, avatarUrl);
    return node;
}

function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('theme', theme);
}

applyTheme(localStorage.getItem('theme') || 'light');

$('themeBtn').onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
};

function applyLang(lang) {
    currentLang = lang === 'en' ? 'en' : 'vi';
    localStorage.setItem('lang', currentLang);
    document.documentElement.lang = currentLang;

    for (const node of document.querySelectorAll('[data-i18n]'))
        node.textContent = t(node.dataset.i18n);
    for (const node of document.querySelectorAll('[data-i18n-placeholder]'))
        node.placeholder = t(node.dataset.i18nPlaceholder);
    for (const node of document.querySelectorAll('[data-i18n-title]'))
        node.title = t(node.dataset.i18nTitle);

    const badge = currentLang.toUpperCase();
    $('authLangBtn').textContent = badge;
    $('langBtn').textContent = badge;

    setAuthMode(authMode);
    $('search').placeholder = sidebarTab === 'conversations' ? t('searchConversations') : t('searchUsers');

    if (me) {
        setConnectionUi(connection?.state === 'Connected');
        if (!$('pushBtn').hidden) updatePushUi(pushSubscribed);
        renderConversations();
        renderUsers();
        renderHeader();
        if (currentId) renderMessages();
        if ($('membersDialog').open) renderMembers();
        if ($('bgDialog').open) renderBgPresets();
    }
}

function toggleLang() {
    applyLang(currentLang === 'vi' ? 'en' : 'vi');
}

$('authLangBtn').onclick = toggleLang;
$('langBtn').onclick = toggleLang;

function setAuthMode(mode) {
    authMode = mode;
    $('loginTab').classList.toggle('active', mode === 'login');
    $('registerTab').classList.toggle('active', mode === 'register');
    $('displayNameField').hidden = mode === 'login';
    $('authSubmitBtn').textContent = mode === 'login' ? t('login') : t('createAccount');
    $('password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    $('authError').textContent = '';
}

$('loginTab').onclick = () => setAuthMode('login');
$('registerTab').onclick = () => setAuthMode('register');

async function authenticate(action) {
    $('authError').textContent = '';
    $('authSubmitBtn').disabled = true;
    try {
        const data = await api('POST', '/api/auth/' + action, {
            userName: $('userName').value.trim(),
            displayName: $('displayName').value,
            password: $('password').value
        });
        token = data.token;
        me = data.user;
        localStorage.setItem('token', token);
        localStorage.setItem('me', JSON.stringify(me));
        startChat();
    } catch (error) {
        $('authError').textContent = translateServerText(error.message);
    } finally {
        $('authSubmitBtn').disabled = false;
    }
}

function leave() {
    localStorage.removeItem('token');
    localStorage.removeItem('me');
    location.href = '/';
}

$('authView').onsubmit = event => {
    event.preventDefault();
    authenticate(authMode);
};

$('logoutBtn').onclick = async () => {
    await disablePush().catch(() => { });
    leave();
};

function setSidebarTab(tab) {
    if (sidebarTab !== tab) $('search').value = '';
    sidebarTab = tab;
    $('tabConversations').classList.toggle('active', tab === 'conversations');
    $('tabUsers').classList.toggle('active', tab === 'users');
    $('conversationList').hidden = tab !== 'conversations';
    $('userList').hidden = tab !== 'users';
    $('search').placeholder = tab === 'conversations' ? t('searchConversations') : t('searchUsers');
    if (tab === 'conversations') renderConversations();
    else loadUsers();
}

$('tabConversations').onclick = () => setSidebarTab('conversations');
$('tabUsers').onclick = () => setSidebarTab('users');
$('emptyFindBtn').onclick = () => setSidebarTab('users');
$('emptyGroupBtn').onclick = () => $('newGroupBtn').click();
$('backBtn').onclick = () => closeConversation();

async function startChat() {
    $('authView').hidden = true;
    $('chatView').hidden = false;
    $('myName').textContent = me.displayName;
    setAvatar($('myAvatar'), me.displayName, false, false, me.avatarUrl);

    buildEmojiPicker();
    await loadConversations();
    await loadUsers();
    await connect();
    setupPush();

    const idFromPush = Number(new URLSearchParams(location.search).get('c'));
    if (conversations.some(c => c.id === idFromPush)) openConversation(idFromPush);
    history.replaceState(null, '', '/');
}

function setConnectionUi(connected) {
    $('connectionState').textContent = connected ? t('active') : t('reconnecting');
    $('connectionState').parentElement.classList.toggle('offline', !connected);
    $('connectionDot').className = 'mini-dot ' + (connected ? 'online' : 'offline');
}

async function connect() {
    connection = new signalR.HubConnectionBuilder()
        .withUrl('/hubs/chat', { accessTokenFactory: () => token })
        .withAutomaticReconnect({ nextRetryDelayInMilliseconds: () => 3000 })
        .build();

    connection.on('ReceiveMessage', onMessage);
    connection.on('MessageUpdated', onMessageUpdated);
    connection.on('ReactionUpdated', onReactionUpdated);
    connection.on('UserTyping', onTyping);
    connection.on('MessageRead', onRead);
    connection.on('OnlineUsers', onOnlineUsers);
    connection.on('PresenceChanged', onPresenceChanged);
    connection.on('UserUpdated', onUserUpdated);
    connection.on('ConversationCreated', loadConversations);
    connection.on('ConversationUpdated', loadConversations);
    connection.on('MemberAdded', loadConversations);
    connection.on('MemberRemoved', loadConversations);

    connection.onreconnecting(() => setConnectionUi(false));
    connection.onreconnected(onReconnected);

    await connection.start();
    setConnectionUi(true);
}

async function onReconnected() {
    setConnectionUi(true);
    await loadConversations();

    if (currentId) {
        const missed = await api('GET', `/api/conversations/${currentId}/sync?afterId=${lastMessageId()}`);
        missed.forEach(m => addMessage(m));
        markAsRead();
    }

    pending.forEach(send);
}

async function loadConversations() {
    conversations = await api('GET', '/api/conversations');
    if (currentId && !currentConversation()) closeConversation();
    renderConversations();
    renderHeader();
    if ($('membersDialog').open) renderMembers();
}

function updateUnreadBadge() {
    const total = conversations.reduce((sum, c) => sum + (c.unread || 0), 0);
    $('totalUnread').textContent = total > 99 ? '99+' : total;
    $('totalUnread').hidden = total === 0;
    document.title = total > 0 ? `(${total}) ${t('appTitle')}` : t('appTitle');
}

function formatPreview(conversation) {
    const last = conversation.lastMessage;
    if (!last) return t('noMessagesYet');
    if (last.isDeleted) return t('recalledMessage');

    let body = last.content;
    if (!body && last.type === 'Image') body = t('imagePreview');
    else if (!body && last.type === 'File') body = '📎 ' + (last.attachmentName || t('fileFallback'));

    if (last.type === 'System') return translateServerText(body);
    if (last.senderId === me.id) return t('youPrefix') + body;
    if (conversation.type === 'Group') return last.senderName + ': ' + body;
    return body;
}

function renderConversations() {
    conversations.sort((a, b) => (b.lastMessage?.id ?? 0) - (a.lastMessage?.id ?? 0));
    updateUnreadBadge();

    const query = sidebarTab === 'conversations' ? $('search').value.trim().toLowerCase() : '';
    const filtered = query
        ? conversations.filter(c =>
            conversationName(c).toLowerCase().includes(query) ||
            (c.lastMessage?.content || '').toLowerCase().includes(query))
        : conversations;

    $('conversationList').replaceChildren(...filtered.map(conversation => {
        const name = conversationName(conversation);
        const isGroup = conversation.type === 'Group';
        const partner = isGroup ? null : otherMember(conversation);
        const isOnline = !isGroup && onlineUsers.has(partner?.userId);

        const item = el('li', conversation.id === currentId ? 'active' : '');
        const text = el('div', 'text');
        const topRow = el('div', 'top-row');
        const nameBox = el('div', 'name', name);
        if (conversation.isMuted) nameBox.append(el('span', '', '🔕'));
        topRow.append(nameBox);
        if (conversation.lastMessage?.createdAt)
            topRow.append(el('span', 'time', formatListTime(conversation.lastMessage.createdAt)));

        text.append(topRow, el('div', 'preview' + (conversation.unread > 0 ? ' unread' : ''), formatPreview(conversation)));
        item.append(makeAvatar(name, isGroup, isOnline, false, partner?.avatarUrl), text);
        if (conversation.unread > 0) item.append(el('span', 'pill', conversation.unread > 99 ? '99+' : conversation.unread));
        item.onclick = () => openConversation(conversation.id);
        return item;
    }));

    updateSidebarEmpty(filtered.length);
}

function updateSidebarEmpty(count) {
    if (sidebarTab === 'conversations') {
        $('sidebarEmpty').hidden = count > 0;
        if (count === 0)
            $('sidebarEmpty').textContent = conversations.length === 0
                ? t('noConversations')
                : t('noMatchingConversations');
    } else {
        $('sidebarEmpty').hidden = count > 0;
        if (count === 0) $('sidebarEmpty').textContent = t('noUsersFound');
    }
}

async function openConversation(id) {
    stopTyping();
    cancelEdit();
    clearAttachment();
    closeMsgSearch();
    openReactFor = null;
    currentId = id;
    typingUsers.clear();

    const loaded = await api('GET', `/api/conversations/${id}/messages?limit=30`);
    if (currentId !== id) return;

    messages = loaded;
    hasMore = loaded.length === 30;
    for (const message of pending.values())
        if (message.conversationId === id) messages.push(message);

    $('emptyState').hidden = true;
    $('conversationView').hidden = false;
    $('chatView').classList.add('has-chat');
    renderConversations();
    renderHeader();
    renderMessages('bottom');
    markAsRead();
    $('messageInput').focus();
}

function closeConversation() {
    stopTyping();
    cancelEdit();
    clearAttachment();
    closeMsgSearch();
    openReactFor = null;
    currentId = null;
    messages = [];
    typingUsers.clear();
    $('conversationView').hidden = true;
    $('emptyState').hidden = false;
    $('chatView').classList.remove('has-chat');
    $('membersDialog').close();
    $('bgDialog').close();
    renderConversations();
}

function renderHeader() {
    const conversation = currentConversation();
    if (!conversation) return;

    const name = conversationName(conversation);
    const isGroup = conversation.type === 'Group';
    const partner = isGroup ? null : otherMember(conversation);
    const isOnline = !isGroup && onlineUsers.has(partner?.userId);

    setAvatar($('headerAvatar'), name, isGroup, isOnline, partner?.avatarUrl);
    $('title').textContent = name;
    $('membersBtn').hidden = !isGroup;
    applyChatTheme(conversation.theme);
    $('muteBtn').classList.toggle('active', !!conversation.isMuted);
    $('muteBtn').title = conversation.isMuted ? t('muteOn') : t('muteOff');

    const typingNames = conversation.members.filter(m => typingUsers.has(m.userId)).map(m => m.displayName);
    if (typingNames.length > 0) {
        $('status').textContent = typingNames.join(', ') + ' ' + t('typingShort');
        $('typingBar').hidden = false;
        $('typingBar').replaceChildren(
            el('span', 'typing-dots'),
            el('span', '', typingNames.join(', ') + ' ' + t('typingLong'))
        );
        $('typingBar').firstChild.append(el('span'), el('span'), el('span'));
    } else {
        $('typingBar').hidden = true;
        const base = isGroup ? `${conversation.members.length} ${t('membersCount')}` : (isOnline ? t('online') : t('offline'));
        $('status').textContent = conversation.isMuted ? `${base} • ${t('mutedStatus')}` : base;
    }
}

$('muteBtn').onclick = async () => {
    const conversation = currentConversation();
    if (!conversation) return;

    const { isMuted } = await api('PUT', `/api/conversations/${currentId}/mute`, { isMuted: !conversation.isMuted });
    conversation.isMuted = isMuted;
    renderHeader();
    renderConversations();
};

function applyChatTheme(theme) {
    const view = $('conversationView');
    const wrap = $('messagesWrap');
    delete view.dataset.chatTheme;
    wrap.classList.remove('has-bg');
    wrap.style.backgroundImage = '';

    if (!theme) return;
    if (theme.startsWith('/uploads/')) {
        wrap.classList.add('has-bg');
        wrap.style.backgroundImage = `url("${theme}")`;
    } else {
        view.dataset.chatTheme = theme;
    }
}

async function saveChatTheme(theme) {
    const conversation = currentConversation();
    if (!conversation) return;

    const res = await api('PUT', `/api/conversations/${currentId}/theme`, { theme });
    conversation.theme = res.theme;
    applyChatTheme(res.theme);
    renderBgPresets();
}

function renderBgPresets() {
    const current = currentConversation()?.theme || '';
    $('bgPresets').replaceChildren(...chatThemes.map(item => {
        const btn = el('button', 'bg-option' + (current === item.id ? ' active' : ''));
        btn.type = 'button';
        const swatch = el('span', 'bg-swatch');
        swatch.style.background = item.preview;
        btn.append(swatch, el('span', '', t(item.nameKey)));
        btn.onclick = () => saveChatTheme(item.id || null);
        return btn;
    }));
}

$('chatThemeBtn').onclick = () => {
    renderBgPresets();
    $('bgDialog').showModal();
};

$('bgCloseBtn').onclick = () => $('bgDialog').close();
$('bgCloseIcon').onclick = () => $('bgDialog').close();
$('bgUploadBtn').onclick = () => $('bgFileInput').click();
$('bgFileInput').onchange = async () => {
    const file = $('bgFileInput').files[0];
    $('bgFileInput').value = '';
    if (!file) return;

    const uploaded = await uploadFile(file);
    if (!uploaded.isImage) return showError(t('onlyImageError'));
    await saveChatTheme(uploaded.url);
    $('bgDialog').close();
};

function closeMsgSearch() {
    $('msgSearchBar').hidden = true;
    $('searchMsgBtn').classList.remove('active');
    $('msgSearchInput').value = '';
    $('msgSearchResults').replaceChildren();
}

$('searchMsgBtn').onclick = () => {
    if ($('msgSearchBar').hidden) {
        $('msgSearchBar').hidden = false;
        $('searchMsgBtn').classList.add('active');
        $('msgSearchInput').focus();
    } else {
        closeMsgSearch();
    }
};

$('msgSearchClose').onclick = closeMsgSearch;

$('msgSearchInput').oninput = () => {
    clearTimeout(searchTimer);
    const q = $('msgSearchInput').value.trim();
    if (!q) {
        $('msgSearchResults').replaceChildren();
        return;
    }
    searchTimer = setTimeout(async () => {
        const id = currentId;
        const results = await api('GET', `/api/conversations/${id}/search?q=${encodeURIComponent(q)}`);
        if (currentId !== id) return;
        renderSearchResults(results);
    }, 250);
};

function renderSearchResults(results) {
    if (results.length === 0) {
        $('msgSearchResults').replaceChildren(el('li', 'sr-empty', t('noSearchResults')));
        return;
    }

    $('msgSearchResults').replaceChildren(...results.map(item => {
        const li = el('li');
        const head = el('div', 'sr-head');
        head.append(el('span', '', item.senderName), el('span', '', formatListTime(item.createdAt) + ' ' + formatTime(item.createdAt)));
        const text = item.content || item.attachmentName || '';
        li.append(head, el('div', '', text));
        li.onclick = () => jumpToMessage(item.id);
        return li;
    }));
}

async function jumpToMessage(messageId) {
    let tries = 0;
    while (!messages.some(m => m.id === messageId) && hasMore && tries < 10) {
        tries++;
        await loadOlderMessages();
    }
    const target = $('messages').querySelector(`[data-msg-id="${messageId}"]`);
    if (!target) return showError(t('msgOutOfRange'));

    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.add('flash');
    setTimeout(() => target.classList.remove('flash'), 1600);
}

function dayKey(value) {
    const date = value ? new Date(value) : new Date();
    return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function dayLabel(value) {
    const date = value ? new Date(value) : new Date();
    const today = new Date();
    if (dayKey(date) === dayKey(today)) return t('today');
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (dayKey(date) === dayKey(yesterday)) return t('yesterday');
    return date.toLocaleDateString(dateLocale());
}

function isSameGroup(a, b) {
    if (!a || !b || a.type === 'System' || b.type === 'System') return false;
    if (a.senderId !== b.senderId || dayKey(a.createdAt) !== dayKey(b.createdAt)) return false;
    if (!a.createdAt || !b.createdAt) return true;
    return Math.abs(new Date(b.createdAt) - new Date(a.createdAt)) < 180000;
}

function buildBubble(message) {
    if (message.isDeleted) return el('div', 'bubble deleted', t('recalledMessage'));

    const bubble = el('div', 'bubble');
    if (message.type === 'Image' && message.attachmentUrl) {
        const img = el('img', 'msg-image');
        img.src = message.attachmentUrl;
        img.alt = message.attachmentName || t('imageAlt');
        img.onclick = () => window.open(message.attachmentUrl, '_blank');
        bubble.append(img);
    } else if (message.type === 'File' && message.attachmentUrl) {
        const link = el('a', 'msg-file', '📎 ' + (message.attachmentName || t('downloadFile')));
        link.href = message.attachmentUrl;
        link.target = '_blank';
        link.download = message.attachmentName || '';
        bubble.append(link);
    }

    if (message.content) {
        if (message.type === 'Image' || message.type === 'File')
            bubble.append(el('div', 'msg-caption', message.content));
        else
            bubble.textContent = message.content;
    }
    return bubble;
}

function buildReactions(conversation, message) {
    const list = message.reactions || [];
    if (list.length === 0) return null;

    const grouped = new Map();
    for (const r of list) {
        if (!grouped.has(r.emoji)) grouped.set(r.emoji, []);
        grouped.get(r.emoji).push(r.userId);
    }

    const row = el('div', 'reactions');
    for (const [emoji, userIds] of grouped) {
        const pill = el('button', 'reaction-pill' + (userIds.includes(me.id) ? ' mine' : ''), `${emoji} ${userIds.length}`);
        pill.type = 'button';
        pill.title = userIds.map(id => memberName(conversation, id)).join(', ');
        pill.onclick = () => toggleReaction(message.id, emoji);
        row.append(pill);
    }
    return row;
}

function buildMessageActions(message, isMine) {
    const actions = el('div', 'msg-actions');

    const reactBtn = el('button', 'msg-act-btn', '☺');
    reactBtn.type = 'button';
    reactBtn.title = t('reactAction');
    reactBtn.onclick = event => {
        event.stopPropagation();
        openReactFor = openReactFor === message.id ? null : message.id;
        renderMessages();
    };
    actions.append(reactBtn);

    if (isMine) {
        if (message.type === 'Text' || message.content) {
            const editBtn = el('button', 'msg-act-btn', '✎');
            editBtn.type = 'button';
            editBtn.title = t('editAction');
            editBtn.onclick = () => startEdit(message);
            actions.append(editBtn);
        }

        const recallBtn = el('button', 'msg-act-btn', '↩');
        recallBtn.type = 'button';
        recallBtn.title = t('recallAction');
        recallBtn.onclick = () => recallMessage(message);
        actions.append(recallBtn);
    }

    return actions;
}

function renderMessages(scroll) {
    const box = $('messages');
    const oldTop = box.scrollTop;
    const oldHeight = box.scrollHeight;
    const wasAtBottom = oldHeight - oldTop - box.clientHeight < 80;

    const conversation = currentConversation();
    if (!conversation) return;
    const lastMine = messages.findLast(m => m.id && m.senderId === me.id && m.type !== 'System');

    const nodes = [];
    let lastDay = null;

    for (let i = 0; i < messages.length; i++) {
        const message = messages[i];
        const prev = messages[i - 1];
        const next = messages[i + 1];
        const currentDay = dayKey(message.createdAt);

        if (currentDay !== lastDay) {
            const divider = el('div', 'date-divider');
            divider.append(el('span', '', dayLabel(message.createdAt)));
            nodes.push(divider);
            lastDay = currentDay;
        }

        if (message.type === 'System') {
            nodes.push(el('div', 'system', translateServerText(message.content)));
            continue;
        }

        const isMine = message.senderId === me.id;
        const sameAsPrev = isSameGroup(prev, message);
        const sameAsNext = isSameGroup(message, next);
        const row = el('div', 'message' + (isMine ? ' mine' : '') + (message.id ? '' : ' pending') + (sameAsPrev ? ' grouped' : ''));
        if (message.id) row.dataset.msgId = message.id;

        if (!isMine && conversation.type === 'Group' && !sameAsPrev)
            row.append(el('div', 'sender', message.senderName));

        const bubbleRow = el('div', 'bubble-row');
        bubbleRow.append(buildBubble(message));
        if (message.id && !message.isDeleted)
            bubbleRow.append(buildMessageActions(message, isMine));
        row.append(bubbleRow);

        if (openReactFor === message.id && !message.isDeleted) {
            const picker = el('div', 'react-picker');
            picker.onclick = event => event.stopPropagation();
            for (const emoji of quickReactions) {
                const btn = el('button', '', emoji);
                btn.type = 'button';
                btn.onclick = () => {
                    openReactFor = null;
                    toggleReaction(message.id, emoji);
                };
                picker.append(btn);
            }
            row.append(picker);
        }

        const reactionsRow = buildReactions(conversation, message);
        if (reactionsRow) row.append(reactionsRow);

        if (!sameAsNext || !message.id || message === lastMine || message.editedAt) {
            const meta = el('div', 'meta');
            meta.append(el('span', '', message.id ? formatTime(message.createdAt) : t('sending')));
            if (message.editedAt && !message.isDeleted)
                meta.append(el('span', '', t('editedTag')));
            if (message === lastMine) {
                const seen = seenText(conversation, message);
                meta.append(el('span', '', seen ? '✓✓ ' + seen : t('sent')));
            }
            row.append(meta);
        }

        nodes.push(row);
    }

    box.replaceChildren(...nodes);

    if (scroll === 'older') box.scrollTop = box.scrollHeight - oldHeight;
    else if (scroll === 'bottom' || wasAtBottom) box.scrollTop = box.scrollHeight;
    else box.scrollTop = oldTop;

    updateScrollButton();
}

function formatTime(value) {
    return new Date(value).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
}

function formatListTime(value) {
    const date = new Date(value);
    if (dayKey(date) === dayKey(new Date())) return formatTime(value);
    return date.toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit' });
}

function seenText(conversation, message) {
    const names = conversation.members
        .filter(m => m.userId !== me.id && m.lastReadMessageId >= message.id)
        .map(m => m.displayName);

    if (names.length === 0) return '';
    return conversation.type === 'Group' ? t('seenBy') + names.join(', ') : t('seen');
}

function addMessage(message, scroll) {
    const index = messages.findIndex(m => m.clientMessageId === message.clientMessageId);
    if (index >= 0) messages[index] = message;
    else messages.push(message);

    messages.sort((a, b) => (a.id ?? Number.MAX_SAFE_INTEGER) - (b.id ?? Number.MAX_SAFE_INTEGER));
    renderMessages(scroll);
}

function updateScrollButton() {
    const box = $('messages');
    const dist = box.scrollHeight - box.scrollTop - box.clientHeight;
    $('scrollBottomBtn').hidden = dist < 140;
}

$('scrollBottomBtn').onclick = () => {
    $('messages').scrollTo({ top: $('messages').scrollHeight, behavior: 'smooth' });
};

async function loadOlderMessages() {
    if (!hasMore || loadingMore || !messages[0]?.id) return;

    loadingMore = true;
    $('loadingOlder').hidden = false;
    const id = currentId;
    try {
        const older = await api('GET', `/api/conversations/${id}/messages?beforeId=${messages[0].id}&limit=30`);
        if (currentId !== id) return;

        hasMore = older.length === 30;
        messages = [...older, ...messages];
        renderMessages('older');
    } finally {
        loadingMore = false;
        $('loadingOlder').hidden = true;
    }
}

$('messages').onscroll = () => {
    updateScrollButton();
    if ($('messages').scrollTop <= 0) loadOlderMessages();
};

function updateSendState() {
    const hasText = !!$('messageInput').value.trim();
    const canAttach = !editingMessage && !!selectedFile;
    $('sendBtn').disabled = !(hasText || canAttach);
}

function resizeInput() {
    const input = $('messageInput');
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
    updateSendState();
}

function startEdit(message) {
    clearAttachment();
    editingMessage = message;
    $('editPreview').textContent = message.content.length > 45 ? message.content.slice(0, 45) + '...' : message.content;
    $('editBar').hidden = false;
    $('messageInput').value = message.content;
    resizeInput();
    $('messageInput').focus();
}

function cancelEdit() {
    if (!editingMessage) return;
    editingMessage = null;
    $('editBar').hidden = true;
    $('messageInput').value = '';
    resizeInput();
}

$('cancelEditBtn').onclick = cancelEdit;

async function recallMessage(message) {
    if (!confirm(t('confirmRecall'))) return;
    if (editingMessage?.id === message.id) cancelEdit();
    await connection.invoke('DeleteMessage', message.id);
}

async function toggleReaction(messageId, emoji) {
    await connection.invoke('ToggleReaction', messageId, emoji);
}

function setAttachment(file) {
    if (!file) return;
    cancelEdit();
    selectedFile = file;
    $('attachName').textContent = file.name;
    $('attachBar').hidden = false;
    updateSendState();
}

function clearAttachment() {
    selectedFile = null;
    $('fileInput').value = '';
    $('attachBar').hidden = true;
    updateSendState();
}

$('attachBtn').onclick = () => $('fileInput').click();
$('fileInput').onchange = () => {
    if ($('fileInput').files[0]) setAttachment($('fileInput').files[0]);
};
$('cancelAttachBtn').onclick = clearAttachment;

$('messageInput').onpaste = event => {
    const file = event.clipboardData?.files?.[0];
    if (file) {
        event.preventDefault();
        setAttachment(file);
    }
};

$('messageInput').onkeydown = event => {
    if (event.key === 'Escape' && editingMessage) return cancelEdit();
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        $('composer').requestSubmit();
    }
};

$('composer').onsubmit = async event => {
    event.preventDefault();
    const content = $('messageInput').value.trim();
    if (!currentId) return;

    if (editingMessage) {
        const target = editingMessage;
        if (target.type === 'Text' && !content) return;
        cancelEdit();
        await connection.invoke('EditMessage', target.id, content);
        return;
    }

    const file = selectedFile;
    if (!content && !file) return;

    $('messageInput').value = '';
    resizeInput();
    stopTyping();
    $('emojiPicker').hidden = true;

    let type = 'Text';
    let attachmentUrl = null;
    let attachmentName = null;

    if (file) {
        clearAttachment();
        const uploaded = await uploadFile(file);
        type = uploaded.isImage ? 'Image' : 'File';
        attachmentUrl = uploaded.url;
        attachmentName = uploaded.name;
    }

    const message = {
        conversationId: currentId,
        clientMessageId: newId(),
        senderId: me.id,
        senderName: me.displayName,
        content,
        type,
        attachmentUrl,
        attachmentName,
        reactions: []
    };
    pending.set(message.clientMessageId, message);
    addMessage(message, 'bottom');
    send(message);
};

async function send(message) {
    try {
        onMessage(await connection.invoke(
            'SendMessage',
            message.conversationId,
            message.content,
            message.clientMessageId,
            message.type,
            message.attachmentUrl ?? null,
            message.attachmentName ?? null
        ));
    } catch (error) {
        if (connection.state !== 'Connected') return;

        pending.delete(message.clientMessageId);
        messages = messages.filter(m => m.clientMessageId !== message.clientMessageId);
        renderMessages();
        showError(error.message);
    }
}

function onMessage(message) {
    pending.delete(message.clientMessageId);

    const conversation = conversations.find(c => c.id === message.conversationId);
    if (!conversation) return loadConversations();

    conversation.lastMessage = message;
    if (message.conversationId === currentId) {
        typingUsers.delete(message.senderId);
        addMessage(message);
        renderHeader();
        markAsRead();
    } else if (message.senderId !== me.id) {
        conversation.unread++;
    }
    renderConversations();
}

function onMessageUpdated(message) {
    const conversation = conversations.find(c => c.id === message.conversationId);
    if (conversation?.lastMessage?.id === message.id) {
        conversation.lastMessage = message;
        renderConversations();
    }

    if (message.conversationId !== currentId) return;
    const index = messages.findIndex(m => m.id === message.id);
    if (index >= 0) {
        messages[index] = message;
        renderMessages();
    }
}

function onReactionUpdated(conversationId, messageId, reactions) {
    if (conversationId !== currentId) return;
    const message = messages.find(m => m.id === messageId);
    if (!message) return;

    message.reactions = reactions;
    renderMessages();
}

function markAsRead() {
    const conversation = currentConversation();
    const myMember = conversation?.members.find(m => m.userId === me.id);
    const lastId = lastMessageId();
    if (!myMember || myMember.lastReadMessageId >= lastId || document.visibilityState !== 'visible') return;

    myMember.lastReadMessageId = lastId;
    conversation.unread = 0;
    connection.invoke('MarkAsRead', currentId, lastId).catch(() => { });
    renderConversations();
}

document.addEventListener('visibilitychange', markAsRead);

function onRead(conversationId, userId, messageId) {
    const conversation = conversations.find(c => c.id === conversationId);
    const member = conversation?.members.find(m => m.userId === userId);
    if (!member) return;

    member.lastReadMessageId = messageId;
    if (userId === me.id) {
        conversation.unread = 0;
        renderConversations();
    }
    if (conversationId === currentId) renderMessages();
}

$('messageInput').oninput = () => {
    resizeInput();
    if (!currentId) return;
    if (!stopTypingTimer) connection.invoke('StartTyping', currentId).catch(() => { });
    clearTimeout(stopTypingTimer);
    stopTypingTimer = setTimeout(stopTyping, 2000);
};

function stopTyping() {
    if (!stopTypingTimer) return;
    clearTimeout(stopTypingTimer);
    stopTypingTimer = null;
    if (currentId) connection.invoke('StopTyping', currentId).catch(() => { });
}

function onTyping(conversationId, userId, isTyping) {
    if (conversationId !== currentId) return;
    if (isTyping) typingUsers.add(userId);
    else typingUsers.delete(userId);
    renderHeader();
}

function buildEmojiPicker() {
    const picker = $('emojiPicker');
    if (picker.childElementCount > 0) return;
    picker.replaceChildren(...emojis.map(emoji => {
        const btn = el('button', '', emoji);
        btn.type = 'button';
        btn.onclick = () => {
            const input = $('messageInput');
            const start = input.selectionStart ?? input.value.length;
            const end = input.selectionEnd ?? input.value.length;
            input.setRangeText(emoji, start, end, 'end');
            resizeInput();
            input.focus();
            picker.hidden = true;
        };
        return btn;
    }));
}

$('emojiBtn').onclick = event => {
    event.stopPropagation();
    $('emojiPicker').hidden = !$('emojiPicker').hidden;
};

document.addEventListener('click', event => {
    if (!event.target.closest('.emoji-wrap')) $('emojiPicker').hidden = true;
    if (openReactFor !== null) {
        openReactFor = null;
        renderMessages();
    }
});

function onOnlineUsers(userIds) {
    onlineUsers.clear();
    userIds.forEach(id => onlineUsers.add(id));
    renderPresence();
}

function onPresenceChanged(userId, isOnline) {
    if (isOnline) onlineUsers.add(userId);
    else onlineUsers.delete(userId);
    typingUsers.delete(userId);
    renderPresence();
    if (isOnline && !users.some(user => user.id === userId)) loadUsers();
}

function renderPresence() {
    $('onlineCount').textContent = [...onlineUsers].filter(id => id !== me?.id).length;
    renderConversations();
    renderUsers();
    renderHeader();
}

async function loadUsers() {
    const search = sidebarTab === 'users' ? $('search').value.trim() : '';
    users = await api('GET', '/api/users' + (search ? '?search=' + encodeURIComponent(search) : ''));
    renderUsers();
}

function renderUsers() {
    $('userList').replaceChildren(...users.map(user => {
        const isOnline = onlineUsers.has(user.id);
        const item = el('li');
        const text = el('div', 'text');
        text.append(
            el('div', 'name', user.displayName),
            el('div', 'preview', isOnline ? t('online') : '@' + user.userName)
        );
        item.append(makeAvatar(user.displayName, false, isOnline, false, user.avatarUrl), text);
        item.onclick = () => startDirectChat(user.id);
        return item;
    }));

    if (sidebarTab === 'users') updateSidebarEmpty(users.length);
}

$('search').oninput = () => {
    if (sidebarTab === 'conversations') renderConversations();
    else loadUsers();
};

async function startDirectChat(userId) {
    const { id } = await api('POST', '/api/conversations', { type: 'Direct', memberIds: [userId] });
    await loadConversations();
    setSidebarTab('conversations');
    openConversation(id);
}

$('newGroupBtn').onclick = async () => {
    const allUsers = await api('GET', '/api/users');

    $('groupName').value = '';
    $('groupUsers').replaceChildren(...allUsers.map(user => {
        const label = el('label', 'check-row');
        const checkbox = el('input');
        checkbox.type = 'checkbox';
        checkbox.value = user.id;
        label.append(checkbox, makeAvatar(user.displayName, false, onlineUsers.has(user.id), true, user.avatarUrl), el('span', '', user.displayName));
        return label;
    }));
    $('groupDialog').showModal();
    $('groupName').focus();
};

$('groupCancelBtn').onclick = () => $('groupDialog').close();
$('groupCloseIcon').onclick = () => $('groupDialog').close();

$('groupCreateBtn').onclick = async () => {
    const memberIds = [...$('groupUsers').querySelectorAll('input:checked')].map(checkbox => checkbox.value);
    const { id } = await api('POST', '/api/conversations', { type: 'Group', name: $('groupName').value, memberIds });

    $('groupDialog').close();
    await loadConversations();
    setSidebarTab('conversations');
    openConversation(id);
};

$('membersBtn').onclick = async () => {
    await renderMembers();
    $('membersDialog').showModal();
};

$('membersCloseBtn').onclick = () => $('membersDialog').close();
$('membersCloseIcon').onclick = () => $('membersDialog').close();

async function renderMembers() {
    const conversation = currentConversation();
    if (!conversation) return;
    const isOwner = conversation.members.some(m => m.userId === me.id && m.role === 'Owner');

    $('renameGroupRow').hidden = !isOwner;
    if (isOwner) $('renameGroupInput').value = conversation.name || '';

    $('memberList').replaceChildren(...conversation.members.map(member => {
        const item = el('li');
        const info = el('div', 'member-info');
        info.append(makeAvatar(member.displayName, false, onlineUsers.has(member.userId), true, member.avatarUrl), el('span', '', member.displayName));
        if (member.role === 'Owner') info.append(el('span', 'role-tag', t('ownerTag')));
        item.append(info);

        if (isOwner && member.userId !== me.id) {
            const removeBtn = el('button', 'danger small', t('remove'));
            removeBtn.onclick = () => removeMember(member.userId);
            item.append(removeBtn);
        }
        return item;
    }));

    $('addMemberRow').hidden = !isOwner;
    if (!isOwner) return;

    const allUsers = await api('GET', '/api/users');
    const candidates = allUsers.filter(user => !conversation.members.some(m => m.userId === user.id));
    $('addMemberBtn').disabled = candidates.length === 0;
    $('addMemberSelect').replaceChildren(...(candidates.length > 0
        ? candidates.map(user => {
            const option = el('option', '', user.displayName);
            option.value = user.id;
            return option;
        })
        : [emptyOption()]));
}

function emptyOption() {
    const option = el('option', '', t('noOneToAdd'));
    option.value = '';
    return option;
}

$('renameGroupBtn').onclick = async () => {
    const name = $('renameGroupInput').value.trim();
    if (!name) return;

    await api('PATCH', `/api/conversations/${currentId}`, { name });
    await loadConversations();
};

$('addMemberBtn').onclick = async () => {
    const userId = $('addMemberSelect').value;
    if (!userId) return;

    await api('POST', `/api/conversations/${currentId}/members`, { userId });
    await loadConversations();
};

$('leaveBtn').onclick = () => removeMember(me.id);

async function removeMember(userId) {
    await api('DELETE', `/api/conversations/${currentId}/members/${userId}`);
    await loadConversations();
}

function updatePushUi(enabled) {
    pushSubscribed = enabled;
    $('pushBtn').hidden = false;
    $('pushBtn').classList.toggle('active', enabled);
    $('pushBtn').title = enabled ? t('pushOn') : t('pushOff');
}

async function setupPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;

    await navigator.serviceWorker.register('/sw.js');
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();

    if (subscription) await savePushSubscription(subscription);
    updatePushUi(!!subscription);

    $('pushBtn').onclick = async () => {
        if (pushSubscribed) {
            await disablePush();
            updatePushUi(false);
            return;
        }

        if (await Notification.requestPermission() !== 'granted')
            return showError(t('pushDenied'));

        const { publicKey } = await api('GET', '/api/push/vapid-public-key');
        await savePushSubscription(await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: publicKey
        }));
        updatePushUi(true);
    };
}

function savePushSubscription(subscription) {
    const { endpoint, keys } = subscription.toJSON();
    return api('POST', '/api/push/subscribe', { endpoint, p256dh: keys.p256dh, auth: keys.auth });
}

async function disablePush() {
    const registration = await navigator.serviceWorker?.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;

    await api('DELETE', '/api/push/subscribe', { endpoint: subscription.endpoint });
    await subscription.unsubscribe();
}

function onUserUpdated(user) {
    if (user.id === me.id) {
        me = user;
        localStorage.setItem('me', JSON.stringify(me));
        $('myName').textContent = me.displayName;
        setAvatar($('myAvatar'), me.displayName, false, false, me.avatarUrl);
    }

    const foundUser = users.find(u => u.id === user.id);
    if (foundUser) {
        foundUser.displayName = user.displayName;
        foundUser.avatarUrl = user.avatarUrl;
    }

    for (const c of conversations) {
        const m = c.members.find(x => x.userId === user.id);
        if (m) {
            m.displayName = user.displayName;
            m.avatarUrl = user.avatarUrl;
        }
    }

    renderConversations();
    renderUsers();
    renderHeader();
    if ($('membersDialog').open) renderMembers();
}

function openProfileDialog() {
    draftAvatarUrl = me.avatarUrl || null;
    $('profileDisplayName').value = me.displayName || '';
    setAvatar($('profileAvatarPreview'), me.displayName, false, false, draftAvatarUrl);
    $('profileDialog').showModal();
}

$('userProfileBtn').onclick = openProfileDialog;
$('profileBtn').onclick = openProfileDialog;
$('profileCancelBtn').onclick = () => $('profileDialog').close();
$('profileCloseIcon').onclick = () => $('profileDialog').close();

$('avatarUploadBtn').onclick = () => $('avatarFileInput').click();
$('avatarFileInput').onchange = async () => {
    const file = $('avatarFileInput').files[0];
    $('avatarFileInput').value = '';
    if (!file) return;

    const uploaded = await uploadFile(file);
    if (!uploaded.isImage) return showError(t('onlyImageError'));
    draftAvatarUrl = uploaded.url;
    setAvatar($('profileAvatarPreview'), $('profileDisplayName').value || me.displayName, false, false, draftAvatarUrl);
};

$('avatarResetBtn').onclick = () => {
    draftAvatarUrl = null;
    setAvatar($('profileAvatarPreview'), $('profileDisplayName').value || me.displayName, false, false, null);
};

$('profileDisplayName').oninput = () => {
    setAvatar($('profileAvatarPreview'), $('profileDisplayName').value || me.displayName, false, false, draftAvatarUrl);
};

$('profileSaveBtn').onclick = async () => {
    const displayName = $('profileDisplayName').value.trim();
    const data = await api('PUT', '/api/auth/profile', { displayName, avatarUrl: draftAvatarUrl });
    token = data.token;
    localStorage.setItem('token', token);
    onUserUpdated(data.user);
    $('profileDialog').close();
};

applyLang(currentLang);
if (token) startChat();
else $('authView').hidden = false;
