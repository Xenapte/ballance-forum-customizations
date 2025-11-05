(function () {
    'use strict';

const processed = new WeakSet();

function nodeExists(node) {
  if (processed.size > 2e3) processed = new WeakSet();
  if (processed.has(node)) return true;
  processed.add(node);
  return false;
}

function addUsername(node, noLink = false) {
  if (nodeExists(node)) return;
  const userItem = node.querySelector('.UserCard-identity');
  if (userItem?.querySelector('._true-username')) return null;
  let userLink = userItem?.querySelector('a[href^="/u/"]'), fullUsername = null;
  if (!userLink) {
    if (!noLink) return null;
    userLink = userItem.querySelector('.username');
    fullUsername = document.querySelector(".item-posts a").getAttribute('href');
  }
  else fullUsername = userLink.getAttribute('href');
  const username = fullUsername.split('/u/')[1];
  const nameBadge = document.createElement(noLink ? 'span' : 'a');
  if (!noLink) {
    nameBadge.href = fullUsername;
    nameBadge.addEventListener('click', (e) => {
      e.preventDefault();
      userLink.click();
    });
  }
  nameBadge.className = '_true-username';
  nameBadge.textContent = `@${username}`;
  userLink.parentNode.insertBefore(nameBadge, userLink.nextSibling);
  userLink.parentNode.insertBefore(document.createTextNode(' '), nameBadge);
  return { userLink, nameBadge };
}

function addForUserDirectory(target) {
  target.childNodes.forEach(node => {
    if (!(node instanceof HTMLElement)) return;
    const result = addUsername(node);
    if (!result) return;
    const { userLink, nameBadge } = result;
    const idBadge = document.createElement('span');
    idBadge.className = '_numeric-user-id';
    idBadge.textContent = `#${node.getAttribute('data-id')}`;
    userLink.parentNode.insertBefore(idBadge, nameBadge.nextSibling);
    userLink.parentNode.insertBefore(document.createTextNode(' '), idBadge);
  });
}

function observeElements(targets, root = document.body) {
  // targets = [ { s: selector, c: callback, o: once = true, e: everyMutation = false }, ... ]
  const observed = new Map();
  const cache = new Map();
  let scheduled = false;

  // Initial run
  for (const { s, c, o = true } of targets) {
    const el = document.querySelector(s);
    if (el) {
      c(el);
      if (o) observed.set(s, true);
    } else {
      observed.set(s, false);
    }
  }

  // Disconnect if everything already found
  if ([...observed.values()].every(v => v)) return;

  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;

    requestAnimationFrame(() => {
      scheduled = false;

      for (const { s, c, o = true, e = false } of targets) {
        const done = observed.get(s);
        if (o && done && !e) continue; // skip if once and not every-mutation

        let el = cache.get(s);
        if (el && !document.contains(el)) el = null;

        if (!el) {
          el = document.querySelector(s);
          cache.set(s, el);
        }

        if (el && (e || !done)) {
          c(el);
          if (o && !e) observed.set(s, true);
        } else if (!el && !o) {
          observed.set(s, false);
        }
      }

      if ([...observed.values()].every(v => v)) observer.disconnect();
    });
  });

  observer.observe(root, { childList: true, subtree: true });
  return observer;
}

const refreshButton = document.createElement('li');
refreshButton.className = 'item-refresh';
refreshButton.innerHTML = `<button class="Button Button--icon hasIcon" type="button" aria-label="刷新" onclick="document.querySelector('.item-nav .active a').click()"><i aria-hidden="true" class="icon fas fa-sync Button-icon"></i><span class="Button-label"></span></button>`;

function insertRefreshButton(actionToolbar) {
  if (document.querySelector('.item-refresh')) return;
  actionToolbar.insertBefore(refreshButton, actionToolbar.firstChild);
}

function insertMentionedPostTextAndSetImg(stream, originalPost) {
  if (nodeExists(originalPost) || originalPost.querySelector('._mentioned-quote')) return;
  const ps = originalPost.querySelectorAll('p');
  ps.forEach(p => {
    const hasNonWhitespaceText = Array.from(p.childNodes)
      .some(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim() !== '');
    const hasOnlyImgs = Array.from(p.children)
      .every(el => el.classList.contains('tieba_stickers'));
    if (!hasNonWhitespaceText && hasOnlyImgs)
      p.classList.add('_only-stickers');
  });
  const p = ps[0];
  // don't parse if the mention is in a quote
  if (p?.parentElement?.parentElement?.tagName === "BLOCKQUOTE") return;
  const a = p?.childNodes[0]; // only with a leading mention
  if (!a || !a?.classList?.contains('PostMention')) return;
  const id = a.getAttribute('data-id');
  if (!id) return;
  const post = stream.querySelector(`.PostStream-item[data-id="${id}"]`);
  if (!post) {
    // use cache if available
    const postData = postDataMap.get(id);
    if (postData) {
      insertMentionedPost(postData.attributes?.number, postData.attributes?.contentHtml, a, p, originalPost);
      return;
    }
    return [id, a, p, originalPost]; // to be fetched later
  }
  const postBody = post.querySelector('.Post-body');
  if (!postBody) return;

  insertMentionedPost(post.getAttribute('data-number'), postBody.innerHTML, a, p, originalPost);
}

const postDataMap = new Map(); // cache fetched post data

// [id, a, p, originalPost]
async function fetchAndInsertMentionedPosts(list) {
  // clear cache if too big
  if (postDataMap.size > 1e3) postDataMap.clear();

  // filter out already cached
  let ids = [...new Set(list.map(item => item[0]))]; // unique ids
  ids = ids.filter(id => !postDataMap.has(id));

  // we still need to process even if the list is empty, as it only contains uncached items
  if (ids.length > 0) { // only fetch if needed
    const resp = await fetch(`/api/posts?filter[id]=${ids.join(',')}`);
    if (!resp.ok) {
      list.forEach(item => processed.delete(item[3]));
      return;
    }
    const data = await resp.json();
    if (!(data && data.data && Array.isArray(data.data)))
      return;
    data.data.forEach(postData => {
      if (postData && postData.type === "posts" && postData.id) {
        postDataMap.set(postData.id, postData);
      }
    });
  }
  list.forEach(item => {
    const [id, a, p, originalPost] = item;
    const postData = postDataMap.get(id);
    if (postData)
      insertMentionedPost(postData.attributes?.number, postData.attributes?.contentHtml, a, p, originalPost);
  });
}

function insertMentionedPost(postNumber, postTextHTML, a, p, originalPost) {
  if (!a || !p) return;

  const quote = document.createElement('blockquote');
  quote.className = '_mentioned-quote';
  quote.innerHTML = `<span class='postNumber'>#${postNumber}</span><div class='_mentioned-content'></div>`;
  const content = quote.querySelector('._mentioned-content');
  content.innerHTML = postTextHTML || '[无法获取引用内容]';
  const firstChild = content.childNodes[0];
  if (!firstChild) return;
  let mention = firstChild.childNodes[0];
  if (mention && mention.classList?.contains('PostMention') && firstChild.contains(mention))
    firstChild.removeChild(mention);

  // test if content has more than one htmlelement child
  if (content.firstChild?.tagName !== 'P' || content.firstChild?.querySelector('br')) {
    // move a to quote's firstchild
    quote.insertBefore(a, quote.firstChild);
  }
  else {
    // move a to firstchild's firstchild
    firstChild.insertBefore(document.createTextNode(' '), firstChild.firstChild);
    firstChild.insertBefore(a, firstChild.firstChild);
  };
  // for 'p' (mentioned at ps[0]), remove all leading empty/whitespace/br nodes
  while (p.firstChild && ((p.firstChild.nodeType === Node.ELEMENT_NODE && p.firstChild.tagName === 'BR') ||
    (p.firstChild.nodeType === Node.TEXT_NODE && p.firstChild.textContent.trim().length === 0)))
    p.removeChild(p.firstChild);
  a.classList.add('_orig-poster');
  quote.onclick = () => a.click();
  originalPost.parentNode.insertBefore(quote, originalPost);
}

function checkPosts(stream) {
  let needsFetch = new Set();
  stream.querySelectorAll('.Post-body').forEach(el => {
    const res = insertMentionedPostTextAndSetImg(stream, el);
    if (res) needsFetch.add(res);
  });
  if (needsFetch.size > 0) fetchAndInsertMentionedPosts([...needsFetch]);
}

observeElements([
  { s: '.UserDirectoryList-users', c: addForUserDirectory, o: false, e: false },
  { s: '.UserCard--popover', c: addUsername, o: false, e: false },
  { s: '.UserHero', c: el => addUsername(el, true), o: false, e: false },
  { s: '.IndexPage-toolbar-action', c: insertRefreshButton, o: false, e: false },
  { s: '.PostStream', c: checkPosts, o: false, e: false },
], document.querySelector('main'));

})();
