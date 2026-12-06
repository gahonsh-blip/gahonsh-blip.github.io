// 1. Remember and persist light/dark theme preference
(function() {
    function applyTheme() {
        if (localStorage.getItem("theme") === "light" && document.body) {
            document.body.classList.add("light-mode");
        }
    }

    function initThemeObserver() {
        if (!document.body) return;
        applyTheme();
        
        // Persist only when the theme value actually CHANGED. The observer
        // fires on every <body> class mutation (menu open, modal, scroll
        // state), so saving each time re-wrote the wrong theme and the
        // light/dark choice flipped back on its own.
        let lastSaved = localStorage.getItem("theme") === "light" ? "light" : "dark";
        const observer = new MutationObserver(function() {
            const current = document.body.classList.contains("light-mode") ? "light" : "dark";
            if (current !== lastSaved) {
                lastSaved = current;
                localStorage.setItem("theme", current);
            }
        });

        observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }

    if (document.body) {
        initThemeObserver();
    } else {
        document.addEventListener("DOMContentLoaded", initThemeObserver);
    }
})();

