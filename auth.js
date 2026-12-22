/**
 * Gahonsh Freelancing Marketplace - Universal Authentication UI Module
 * Handles Login/Signup Modal, Role Selection, Mobile Sync, Profile Modal & Session State.
 */

(function() {
    window.GahonshAuthUI = window.GahonshAuthUI || {};

    let _currentUser = null;

    function esc(value) {
        return String(value ?? '').replace(/[&<>"']/g, (m) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[m]));
    }

    // ========================================================================
    // 1. INJECT MODAL DOM AND STYLES
    // ========================================================================
    function injectStylesAndDOM() {
        if (document.getElementById('gahonsh-auth-styles')) return;

        const style = document.createElement('style');
        style.id = 'gahonsh-auth-styles';
        style.innerHTML = `
            /* MODAL BACKDROP */
            .gahonsh-modal-backdrop {
                position: fixed;
                top: 0;
                left: 0;
                width: 100vw;
                height: 100vh;
                background: rgba(3, 7, 18, 0.85);
                backdrop-filter: blur(8px);
                -webkit-backdrop-filter: blur(8px);
                display: none;
                align-items: center;
                justify-content: center;
                z-index: 99999;
                padding: 15px;
                box-sizing: border-box;
            }
            .gahonsh-modal-backdrop.active {
                display: flex;
            }

            /* AUTH MODAL BOX */
            .gahonsh-auth-box {
                background: #0b1329;
                border: 1px solid rgba(0, 255, 204, 0.2);
                box-shadow: 0 20px 50px rgba(0, 0, 0, 0.8), 0 0 30px rgba(0, 255, 204, 0.1);
                border-radius: 16px;
                width: 100%;
                max-width: 460px;
                padding: 30px;
                position: relative;
                color: #ffffff;
                box-sizing: border-box;
                max-height: 90vh;
                overflow-y: auto;
            }

            .gahonsh-close-btn {
                position: absolute;
                top: 18px;
                right: 18px;
                background: transparent;
                border: none;
                color: #8a99ad;
                font-size: 1.4rem;
                cursor: pointer;
                line-height: 1;
                transition: color 0.2s;
            }
            .gahonsh-close-btn:hover {
                color: #00ffcc;
            }

            /* TABS */
            .gahonsh-tabs {
                display: flex;
                border-bottom: 1px solid rgba(255, 255, 255, 0.1);
                margin-bottom: 24px;
            }
            .gahonsh-tab-btn {
                flex: 1;
                background: transparent;
                border: none;
                color: #8a99ad;
                font-size: 1rem;
                font-weight: 600;
                padding: 10px;
                cursor: pointer;
                border-bottom: 2px solid transparent;
                transition: all 0.2s;
            }
            .gahonsh-tab-btn.active {
                color: #00ffcc;
                border-bottom-color: #00ffcc;
            }

            /* ROLE SELECTOR */
            .gahonsh-role-picker {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 12px;
                margin-bottom: 20px;
            }
            .gahonsh-role-card {
                background: rgba(255, 255, 255, 0.03);
                border: 1px solid rgba(255, 255, 255, 0.1);
                border-radius: 10px;
                padding: 14px 10px;
                text-align: center;
                cursor: pointer;
                transition: all 0.25s;
            }
            .gahonsh-role-card:hover {
                border-color: rgba(0, 255, 204, 0.4);
                background: rgba(0, 255, 204, 0.05);
            }
            .gahonsh-role-card.selected {
                border-color: #00ffcc;
                background: rgba(0, 255, 204, 0.1);
            }
            .gahonsh-role-card i {
                font-size: 1.4rem;
                color: #00ffcc;
                margin-bottom: 6px;
                display: block;
            }
            .gahonsh-role-card h4 {
                font-size: 0.9rem;
                margin-bottom: 2px;
                color: #fff;
            }
            .gahonsh-role-card p {
                font-size: 0.72rem;
                color: #8a99ad;
                margin: 0;
            }

            /* INPUTS & BUTTONS */
            .gahonsh-input-group {
                margin-bottom: 16px;
            }
            .gahonsh-input-group label {
                display: block;
                font-size: 0.85rem;
                color: #8a99ad;
                margin-bottom: 6px;
                font-weight: 500;
            }
            .gahonsh-input-group input,
            .gahonsh-input-group select,
            .gahonsh-input-group textarea {
                width: 100%;
                background: rgba(255, 255, 255, 0.05);
                border: 1px solid rgba(255, 255, 255, 0.15);
                padding: 12px 14px;
                border-radius: 8px;
                color: #ffffff;
                font-size: 0.95rem;
                box-sizing: border-box;
                transition: border-color 0.2s;
                font-family: inherit;
            }
            .gahonsh-input-group input:focus,
            .gahonsh-input-group select:focus,
            .gahonsh-input-group textarea:focus {
                outline: none;
                border-color: #00ffcc;
                background: rgba(255, 255, 255, 0.08);
            }

            .gahonsh-portfolio-list {
                display: grid;
                gap: 10px;
                margin: 4px 0 14px;
            }
            .gahonsh-portfolio-item {
                border: 1px solid rgba(255, 255, 255, 0.1);
                border-radius: 10px;
                padding: 12px 14px;
                background: rgba(255, 255, 255, 0.03);
            }
            .gahonsh-portfolio-item strong { display: block; font-size: 0.9rem; margin-bottom: 4px; }
            .gahonsh-portfolio-item p { margin: 0 0 6px; color: #8a99ad; font-size: 0.8rem; line-height: 1.45; }
            .gahonsh-portfolio-item a { color: #00ffcc; font-size: 0.8rem; }
            .gahonsh-portfolio-remove {
                background: transparent;
                border: 1px solid rgba(255, 255, 255, 0.15);
                color: #fca5a5;
                border-radius: 7px;
                padding: 5px 9px;
                font-size: 0.75rem;
                cursor: pointer;
                margin-top: 8px;
            }
            .gahonsh-portfolio-empty { color: #8a99ad; font-size: 0.82rem; margin: 0 0 12px; }
            .gahonsh-portfolio-add { display: grid; gap: 8px; }
            .gahonsh-portfolio-add input,
            .gahonsh-portfolio-add textarea {
                width: 100%;
                box-sizing: border-box;
                background: rgba(255, 255, 255, 0.04);
                border: 1px solid rgba(255, 255, 255, 0.12);
                border-radius: 8px;
                padding: 9px 10px;
                color: #fff;
                font-family: inherit;
                font-size: 0.84rem;
            }
            .gahonsh-portfolio-add textarea { min-height: 66px; resize: vertical; }
            .gahonsh-portfolio-add button {
                justify-self: start;
                background: rgba(0, 255, 204, 0.12);
                border: 1px solid rgba(0, 255, 204, 0.4);
                color: #00ffcc;
                border-radius: 8px;
                padding: 9px 14px;
                font-weight: 700;
                font-size: 0.82rem;
                cursor: pointer;
                min-height: 42px;
            }

            .gahonsh-submit-btn {
                width: 100%;
                background: linear-gradient(135deg, #00ffcc 0%, #0077ff 100%);
                color: #070c19;
                border: none;
                padding: 13px;
                border-radius: 8px;
                font-weight: 700;
                font-size: 0.95rem;
                cursor: pointer;
                transition: transform 0.2s, box-shadow 0.2s;
                margin-top: 10px;
            }
            .gahonsh-submit-btn:hover {
                transform: translateY(-2px);
                box-shadow: 0 6px 20px rgba(0, 255, 204, 0.35);
            }

            /* TOAST NOTIFICATION */
            .gahonsh-toast {
                position: fixed;
                bottom: 24px;
                right: 24px;
                background: #0b1329;
                color: #ffffff;
                border: 1px solid rgba(0, 255, 204, 0.3);
                padding: 14px 20px;
                border-radius: 10px;
                box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6);
                z-index: 100000;
                display: flex;
                align-items: center;
                gap: 12px;
                font-size: 0.9rem;
                animation: slideUpToast 0.3s ease-out;
                max-width: calc(100vw - 48px);
            }
            @keyframes slideUpToast {
                from { transform: translateY(20px); opacity: 0; }
                to { transform: translateY(0); opacity: 1; }
            }

            /* USER BADGE IN NAV */
            .user-auth-badge {
                display: inline-flex;
                align-items: center;
                gap: 8px;
                background: rgba(0, 255, 204, 0.1);
                border: 1px solid rgba(0, 255, 204, 0.3);
                padding: 6px 14px;
                border-radius: 50px;
                font-size: 0.85rem;
                color: #00ffcc !important;
                font-weight: 600;
                text-decoration: none;
                transition: all 0.2s;
            }
            .user-auth-badge:hover {
                background: rgba(0, 255, 204, 0.2);
                border-color: #00ffcc;
            }

            /* SUPABASE CONFIG BANNER */
            .config-banner-notice {
                background: linear-gradient(90deg, #111d38, #0b1329);
                border-bottom: 1px solid rgba(0, 255, 204, 0.3);
                padding: 10px 20px;
                display: flex;
                align-items: center;
                justify-content: space-between;
                font-size: 0.85rem;
                color: #e2e8f0;
                z-index: 1000;
                position: relative;
                flex-wrap: wrap;
                gap: 10px;
            }
            .config-banner-btn {
                background: #00ffcc;
                color: #070c19;
                border: none;
                padding: 5px 14px;
                border-radius: 4px;
                font-size: 0.8rem;
                font-weight: 700;
                cursor: pointer;
            }
        `;
        document.head.appendChild(style);

        // Inject Auth & Config & Profile Edit Modal Container
        const modalContainer = document.createElement('div');
        modalContainer.id = 'gahonsh-auth-modal-root';
        modalContainer.innerHTML = `
            <!-- AUTHENTICATION MODAL -->
            <div class="gahonsh-modal-backdrop" id="authModalBackdrop">
                <div class="gahonsh-auth-box">
                    <button class="gahonsh-close-btn" id="authModalClose" aria-label="Close modal">&times;</button>
                    <div class="gahonsh-tabs">
                        <button class="gahonsh-tab-btn active" id="tabSignIn">Sign In</button>
                        <button class="gahonsh-tab-btn" id="tabSignUp">Join Gahonsh</button>
                    </div>

                    <!-- SIGN IN FORM -->
                    <form id="signInForm">
                        <div class="gahonsh-input-group">
                            <label>Email Address</label>
                            <input type="email" id="signInEmail" placeholder="yourname@domain.com" required autocomplete="email">
                        </div>
                        <div class="gahonsh-input-group">
                            <label>Password</label>
                            <input type="password" id="signInPassword" placeholder="••••••••" required autocomplete="current-password">
                        </div>
                        <button type="submit" class="gahonsh-submit-btn" id="btnSubmitSignIn">Sign In</button>
                    </form>

                    <!-- SIGN UP FORM -->
                    <form id="signUpForm" style="display:none;">
                        <label style="display:block; font-size:0.85rem; color:#8a99ad; margin-bottom:8px; font-weight:600;">Choose Your Account Type</label>
                        <div class="gahonsh-role-picker">
                            <div class="gahonsh-role-card selected" id="roleCardClient" data-role="client">
                                <i class="fa-solid fa-briefcase"></i>
                                <h4>I want to Hire</h4>
                                <p>Post jobs & hire top talent</p>
                            </div>
                            <div class="gahonsh-role-card" id="roleCardFreelancer" data-role="freelancer">
                                <i class="fa-solid fa-laptop-code"></i>
                                <h4>I want to Work</h4>
                                <p>Bid & find freelance work</p>
                            </div>
                        </div>

                        <div class="gahonsh-input-group">
                            <label>Full Name / Company Name</label>
                            <input type="text" id="signUpFullName" placeholder="John Doe or Acme Inc." required minlength="2">
                        </div>
                        <div class="gahonsh-input-group">
                            <label>Email Address</label>
                            <input type="email" id="signUpEmail" placeholder="yourname@domain.com" required autocomplete="email">
                        </div>
                        <div class="gahonsh-input-group">
                            <label>Create Password (min. 6 characters)</label>
                            <input type="password" id="signUpPassword" placeholder="••••••••" required minlength="6" autocomplete="new-password">
                        </div>
                        <button type="submit" class="gahonsh-submit-btn" id="btnSubmitSignUp">Create Account</button>
                    <p id="signUpRateHint" style="display:none;margin:10px 0 0;font-size:13px;color:#fbbf24">Mail service limit reached. Try again in a few minutes, or <a href="contact.html" style="color:#22d3ee">send us a message</a> and we will create your account.</p>
                    </form>
                </div>
            </div>

            <!-- SUPABASE CONFIGURATION MODAL -->
            <div class="gahonsh-modal-backdrop" id="configModalBackdrop">
                <div class="gahonsh-auth-box" style="max-width: 520px;">
                    <button class="gahonsh-close-btn" id="configModalClose" aria-label="Close modal">&times;</button>
                    <h3 style="margin-top:0; color:#00ffcc; display:flex; align-items:center; gap:8px;">
                        <i class="fa-solid fa-database"></i> Connect Supabase Database
                    </h3>
                    <p style="font-size:0.88rem; color:#8a99ad; line-height:1.5;">
                        To activate live Auth, Jobs, Bidding, and Contracts, enter your Supabase Project credentials. You can get these free at <a href="https://supabase.com" target="_blank" rel="noopener noreferrer" style="color:#00ffcc;">supabase.com</a>.
                    </p>
                    <form id="supabaseConfigForm">
                        <div class="gahonsh-input-group">
                            <label>Supabase Project URL</label>
                            <input type="url" id="cfgUrl" placeholder="https://xyzproject.supabase.co" required>
                        </div>
                        <div class="gahonsh-input-group">
                            <label>Supabase Anon (Public) Key</label>
                            <input type="text" id="cfgAnonKey" placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6..." required>
                        </div>
                        <p style="font-size:0.75rem; color:#8a99ad; margin: 4px 0 14px;">
                            💡 <em>Note: Run the SQL in <code>docs/marketplace-schema.sql</code> once in your Supabase SQL Editor to initialize all tables and security policies.</em>
                        </p>
                        <button type="submit" class="gahonsh-submit-btn">Save & Connect</button>
                    </form>
                </div>
            </div>

            <!-- PROFILE EDIT MODAL -->
            <div class="gahonsh-modal-backdrop" id="profileEditModalBackdrop">
                <div class="gahonsh-auth-box" style="max-width: 520px;">
                    <button class="gahonsh-close-btn" id="profileEditModalClose" aria-label="Close modal">&times;</button>
                    <h3 style="margin-top:0; color:#00ffcc; display:flex; align-items:center; gap:8px;">
                        <i class="fa-solid fa-user-pen"></i> Edit Profile Information
                    </h3>
                    <form id="profileEditForm">
                        <div class="gahonsh-input-group">
                            <label>Professional Title</label>
                            <input type="text" id="editProfileTitle" placeholder="e.g. Senior Full-Stack Engineer / Excel Automation Expert">
                        </div>
                        <div class="gahonsh-input-group">
                            <label>Location</label>
                            <input type="text" id="editProfileLocation" placeholder="e.g. San Francisco, USA or Remote">
                        </div>
                        <div class="gahonsh-input-group">
                            <label>Hourly Rate ($/hr)</label>
                            <input type="number" id="editProfileRate" min="0" step="1" placeholder="e.g. 50">
                        </div>
                        <div class="gahonsh-input-group">
                            <label>Skills (Comma-separated)</label>
                            <input type="text" id="editProfileSkills" placeholder="e.g. React, Node.js, Excel VBA, PostgreSQL">
                        </div>
                        <div class="gahonsh-input-group">
                            <label for="editProfilePortfolio">Portfolio Website</label>
                            <input type="url" id="editProfilePortfolio" placeholder="https://your-portfolio.com" aria-describedby="editProfilePortfolioHint">
                            <span id="editProfilePortfolioHint" style="display:block; color:#8a99ad; font-size:0.72rem; margin-top:4px;">Optional. Shown on your talent card so clients can open your work.</span>
                        </div>
                        <div class="gahonsh-input-group">
                            <label>Professional Bio / About</label>
                            <textarea id="editProfileBio" rows="4" placeholder="Describe your experience, technical expertise, and delivered solutions..."></textarea>
                        </div>

                        <div class="gahonsh-input-group" id="profileVisibilityGroup" style="display:none; padding:14px; border:1px solid rgba(0,255,204,.22); border-radius:10px; background:rgba(0,255,204,.04);">
                            <label for="editProfileVisibility" style="color:#00ffcc;">Profile visibility</label>
                            <select id="editProfileVisibility" aria-describedby="editProfileVisibilityHint">
                                <option value="public">Public — anyone can view my freelancer profile</option>
                                <option value="members_only">Members only — signed-in marketplace members</option>
                                <option value="private">Private — only I can view my profile</option>
                            </select>
                            <span id="editProfileVisibilityHint" style="display:block; color:#8a99ad; font-size:.74rem; margin-top:6px;">Your legal name, email, phone, contracts and financial records remain private in every setting. Private profiles are hidden from talent search.</span>
                        </div>

                        <div id="clientBusinessFields" style="display:none;">
                            <div class="gahonsh-input-group">
                                <label for="editCompanyName">Company name</label>
                                <input type="text" id="editCompanyName" maxlength="120" placeholder="e.g. Acme Retail Pvt Ltd">
                            </div>
                            <div class="gahonsh-input-group">
                                <label for="editCompanyIndustry">Industry</label>
                                <input type="text" id="editCompanyIndustry" maxlength="80" placeholder="e.g. Retail, Logistics, Education">
                            </div>
                            <div class="gahonsh-input-group">
                                <label for="editCompanySize">Company size</label>
                                <select id="editCompanySize">
                                    <option value="">Prefer not to say</option>
                                    <option value="1-10">1-10 people</option>
                                    <option value="11-50">11-50 people</option>
                                    <option value="51-200">51-200 people</option>
                                    <option value="201-500">201-500 people</option>
                                    <option value="500+">500+ people</option>
                                </select>
                            </div>
                            <div class="gahonsh-input-group">
                                <label for="editCompanyWebsite">Company website</label>
                                <input type="url" id="editCompanyWebsite" maxlength="500" placeholder="https://your-company.com">
                            </div>
                            <div class="gahonsh-input-group">
                                <label for="editCompanyDescription">What your business does</label>
                                <textarea id="editCompanyDescription" rows="3" maxlength="1000" placeholder="A short description clients can read on your record."></textarea>
                            </div>
                        </div>

                        <div id="portfolioItemsGroup" style="display:none;">
                            <div class="gahonsh-input-group">
                                <label>Work samples</label>
                                <p class="gahonsh-portfolio-empty" id="portfolioItemsHint">Add named projects so clients can see the work behind your skills.</p>
                                <div class="gahonsh-portfolio-list" id="portfolioItemsList"></div>
                                <div class="gahonsh-portfolio-add">
                                    <input type="text" id="portfolioTitle" maxlength="120" placeholder="Project title (3-120 characters)" aria-label="Portfolio project title">
                                    <textarea id="portfolioDescription" maxlength="1000" placeholder="What you built and what changed for the client (20-1000 characters)" aria-label="Portfolio project description"></textarea>
                                    <input type="url" id="portfolioProjectUrl" maxlength="500" placeholder="Project link (optional, https://...)" aria-label="Portfolio project link">
                                    <input type="url" id="portfolioImageUrl" maxlength="500" placeholder="Preview image link (optional, https://...)" aria-label="Portfolio preview image link">
                                    <input type="text" id="portfolioSkills" maxlength="300" placeholder="Skills shown, comma-separated" aria-label="Portfolio skills">
                                    <button type="button" id="btnAddPortfolioItem">Add work sample</button>
                                </div>
                            </div>
                        </div>

                        <div class="gahonsh-input-group" style="display: flex; align-items: flex-start; gap: 10px;">
                            <input type="checkbox" id="editProfileEmailNotifications" checked style="margin-top: 4px; width: 18px; height: 18px; flex: 0 0 auto;">
                            <label for="editProfileEmailNotifications" style="margin: 0; font-size: 0.86rem; line-height: 1.45;">
                                Email me about proposals, hires and contract updates
                                <span style="display: block; color: #8a99ad; font-size: 0.76rem; margin-top: 2px;">
                                    The portal always shows them. Turn this off to stop the emails.
                                </span>
                            </label>
                        </div>
                        <div class="gahonsh-input-group" id="verificationGroup">
                            <label>Verification</label>
                            <p id="verificationStatusText" style="font-size: 0.8rem; color: #8a99ad; margin: 0 0 8px;">Not requested yet.</p>
                            <div id="verificationRequestRow" style="display: none; gap: 8px; flex-wrap: wrap;">
                                <select id="verificationMethod" aria-label="How would you like to be verified?">
                                    <option value="video_call">Video call</option>
                                    <option value="business_documents">Business documents</option>
                                    <option value="portfolio_review">Portfolio walk-through</option>
                                    <option value="client_reference">Client reference</option>
                                </select>
                                <input type="text" id="verificationReference" maxlength="200" placeholder="Reference, e.g. company name or call date (optional)" aria-label="Verification reference, optional">
                            </div>
                            <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px;">
                                <button type="button" id="btnRequestVerification" style="display: none; width: auto; margin: 0; padding: 9px 16px; background: transparent; color: #eaf1ff; border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; cursor: pointer; font-weight: 600;">
                                    <i class="fa-solid fa-shield-halved"></i> Request verification
                                </button>
                                <button type="button" id="btnCancelVerification" style="display: none; width: auto; margin: 0; padding: 9px 16px; background: transparent; color: #f87171; border: 1px solid rgba(248,113,113,0.4); border-radius: 8px; cursor: pointer; font-weight: 600;">
                                    <i class="fa-solid fa-xmark"></i> Withdraw request
                                </button>
                            </div>
                        </div>
                        <div class="gahonsh-input-group" id="resumeFieldGroup" style="display: none;">
                            <label>Resume / CV (PDF)</label>
                            <p id="resumeCurrentText" style="font-size: 0.8rem; color: #8a99ad; margin: 0 0 8px;">No resume uploaded yet.</p>
                            <input type="file" id="editProfileResume" accept="application/pdf,.pdf" aria-describedby="resumeHint">
                            <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px;">
                                <button type="button" id="btnUploadResume" class="gahonsh-submit-btn" style="width: auto; margin: 0; padding: 9px 16px;">
                                    <i class="fa-solid fa-upload"></i> Upload Resume
                                </button>
                                <button type="button" id="btnViewResume" style="background: transparent; color: #eaf1ff; border: 1px solid rgba(255,255,255,0.2); padding: 9px 14px; border-radius: 8px; cursor: pointer; font-weight: 600;" disabled>
                                    <i class="fa-solid fa-eye"></i> View
                                </button>
                                <button type="button" id="btnRemoveResume" style="background: transparent; color: #f87171; border: 1px solid rgba(248,113,113,0.4); padding: 9px 14px; border-radius: 8px; cursor: pointer; font-weight: 600;" disabled>
                                    <i class="fa-solid fa-trash"></i> Remove
                                </button>
                            </div>
                            <p id="resumeHint" style="font-size: 0.72rem; color: #8a99ad; margin: 8px 0 0;">
                                PDF only, up to 5 MB. Clients can view it from your talent profile.
                            </p>
                        </div>
                        <button type="submit" class="gahonsh-submit-btn" id="btnSaveProfile">Save Profile Changes</button>
                    </form>
                </div>
            </div>
        `;
        document.body.appendChild(modalContainer);

        attachModalEvents();
    }

    // ========================================================================
    // 2. MODAL EVENT LISTENERS
    // ========================================================================
    let _selectedRole = 'client';

    function formatBytes(bytes) {
        const n = Number(bytes);
        if (!n || n <= 0) return '';
        if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
        return Math.max(1, Math.round(n / 1024)) + ' KB';
    }

    function currentUserId() {
        return _currentUser?.profile?.id || _currentUser?.id || null;
    }

    function setResumeButtons(hasResume) {
        ['btnViewResume', 'btnRemoveResume'].forEach((id) => {
            const btn = document.getElementById(id);
            if (!btn) return;
            btn.disabled = !hasResume;
            btn.style.opacity = hasResume ? '1' : '0.5';
            btn.style.cursor = hasResume ? 'pointer' : 'not-allowed';
        });
    }

    function wireVerificationButtons() {
        const ask = document.getElementById('btnRequestVerification');
        const cancel = document.getElementById('btnCancelVerification');
        if (ask && !ask.dataset.wired) {
            ask.dataset.wired = '1';
            ask.addEventListener('click', requestVerification);
        }
        if (cancel && !cancel.dataset.wired) {
            cancel.dataset.wired = '1';
            cancel.addEventListener('click', cancelVerification);
        }
    }

    function renderResumeState(profile) {
        const text = document.getElementById('resumeCurrentText');
        if (!text) return;
        if (profile && profile.resume_name) {
            const size = formatBytes(profile.resume_size_bytes);
            const when = profile.resume_updated_at
                ? ' · updated ' + new Date(profile.resume_updated_at).toLocaleDateString()
                : '';
            text.textContent = 'Current: ' + profile.resume_name + (size ? ' · ' + size : '') + when;
            setResumeButtons(true);
        } else {
            text.textContent = 'No resume uploaded yet.';
            setResumeButtons(false);
        }
    }

    function attachModalEvents() {
        const authBackdrop = document.getElementById('authModalBackdrop');
        const authClose = document.getElementById('authModalClose');
        const tabSignIn = document.getElementById('tabSignIn');
        const tabSignUp = document.getElementById('tabSignUp');
        const signInForm = document.getElementById('signInForm');
        const signUpForm = document.getElementById('signUpForm');

        const roleCardClient = document.getElementById('roleCardClient');
        const roleCardFreelancer = document.getElementById('roleCardFreelancer');

        const configBackdrop = document.getElementById('configModalBackdrop');
        const configClose = document.getElementById('configModalClose');

        const profileBackdrop = document.getElementById('profileEditModalBackdrop');
        const profileClose = document.getElementById('profileEditModalClose');
        const profileEditForm = document.getElementById('profileEditForm');

        // Tab Switching
        if (tabSignIn && tabSignUp) {
            tabSignIn.onclick = () => {
                tabSignIn.classList.add('active');
                tabSignUp.classList.remove('active');
                signInForm.style.display = 'block';
                signUpForm.style.display = 'none';
            };

            tabSignUp.onclick = () => {
                tabSignUp.classList.add('active');
                tabSignIn.classList.remove('active');
                signInForm.style.display = 'none';
                signUpForm.style.display = 'block';
            };
        }

        // Role Picking
        if (roleCardClient && roleCardFreelancer) {
            roleCardClient.onclick = () => {
                _selectedRole = 'client';
                roleCardClient.classList.add('selected');
                roleCardFreelancer.classList.remove('selected');
            };

            roleCardFreelancer.onclick = () => {
                _selectedRole = 'freelancer';
                roleCardFreelancer.classList.add('selected');
                roleCardClient.classList.remove('selected');
            };
        }

        // Modal Close Buttons
        if (authClose) {
            authClose.onclick = () => authBackdrop.classList.remove('active');
        }
        if (authBackdrop) {
            authBackdrop.onclick = (e) => {
                if (e.target === authBackdrop) authBackdrop.classList.remove('active');
            };
        }

        if (configClose) {
            configClose.onclick = () => configBackdrop.classList.remove('active');
        }
        if (configBackdrop) {
            configBackdrop.onclick = (e) => {
                if (e.target === configBackdrop) configBackdrop.classList.remove('active');
            };
        }

        if (profileClose) {
            profileClose.onclick = () => profileBackdrop.classList.remove('active');
        }
        if (profileBackdrop) {
            profileBackdrop.onclick = (e) => {
                if (e.target === profileBackdrop) profileBackdrop.classList.remove('active');
            };
        }

        // Close on Escape Key
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                if (authBackdrop) authBackdrop.classList.remove('active');
                if (configBackdrop) configBackdrop.classList.remove('active');
                if (profileBackdrop) profileBackdrop.classList.remove('active');
            }
        });

        // Supabase returns provider wording ("Email not confirmed", "email rate
        // limit exceeded") that reads like a crash. Map the ones a member can
        // act on, and keep the rest as-is so an unknown error is never hidden.
        function authMessage(err) {
            const message = String((err && err.message) || err || '');
            if (/email not confirmed/i.test(message)) {
                return 'Your email is not confirmed yet. Open the confirmation link we sent, then sign in again.';
            }
            if (/email rate limit|rate limit|too many requests/i.test(message)) {
                return 'Too many emails were sent in the last hour. Please wait a few minutes and try again.';
            }
            if (/user already registered|already been registered/i.test(message)) {
                return 'An account with this email already exists. Sign in instead.';
            }
            if (/invalid login credentials/i.test(message)) {
                return 'That email and password do not match an account.';
            }
            if (/password should be at least|password is too short/i.test(message)) {
                return 'Choose a password of at least 6 characters.';
            }
            return message || 'Something went wrong. Please try again.';
        }

        // A member who never got the confirmation email has no way back in
        // without this: sign-in fails with "Email not confirmed" forever.
        async function resendConfirmation(email) {
            if (!window.GahonshDB || typeof window.GahonshDB.getClient !== 'function') return false;
            const client = await window.GahonshDB.getClient();
            if (!client || !client.auth || typeof client.auth.resend !== 'function') return false;
            const { error } = await client.auth.resend({ type: 'signup', email });
            if (error) throw error;
            return true;
        }

        // Sign In Handler
        if (signInForm) {
            signInForm.onsubmit = async (e) => {
                e.preventDefault();
                const email = document.getElementById('signInEmail').value.trim();
                const password = document.getElementById('signInPassword').value;
                const btn = document.getElementById('btnSubmitSignIn');

                if (!window.GahonshDB || !window.GahonshDB.Auth) {
                    showToast('❌ Marketplace service not ready. Please try again shortly.');
                    return;
                }

                try {
                    btn.disabled = true;
                    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Signing in...';

                    await window.GahonshDB.Auth.signIn(email, password);
                    authBackdrop.classList.remove('active');
                    signInForm.reset();
                    await refreshUserState();
                    await showLoginSuccess(_currentUser);

                    // Reload the portal only after the member chooses Continue.
                    if (window.location.pathname.includes('marketplace-dashboard')) {
                        window.location.reload();
                    }
                } catch (err) {
                    showToast('❌ ' + authMessage(err));
                    if (/email not confirmed/i.test(String((err && err.message) || ''))) {
                        try {
                            if (email && await resendConfirmation(email)) {
                                showToast('📧 A new confirmation link is on its way.');
                            }
                        } catch (resendError) {
                            // The first message already explains what to do.
                        }
                    }
                } finally {
                    btn.disabled = false;
                    btn.textContent = 'Sign In';
                }
            };
        }

        // Sign Up Handler
        if (signUpForm) {
            signUpForm.onsubmit = async (e) => {
                e.preventDefault();
                const fullName = document.getElementById('signUpFullName').value.trim();
                const email = document.getElementById('signUpEmail').value.trim();
                const password = document.getElementById('signUpPassword').value;
                const btn = document.getElementById('btnSubmitSignUp');

                if (!window.GahonshDB || !window.GahonshDB.Auth) {
                    showToast('❌ Marketplace service not ready. Please try again shortly.');
                    return;
                }

                try {
                    btn.disabled = true;
                    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Creating account...';

                    const signUpResult = await window.GahonshDB.Auth.signUp(email, password, fullName, _selectedRole);
                    const hasSession = !!(signUpResult && signUpResult.session);
                    showToast(hasSession
                        ? '🎉 Account created. Welcome to Gahonsh!'
                        : '🎉 Account created! Check your email to confirm, then sign in.');
                    authBackdrop.classList.remove('active');
                    signUpForm.reset();
                    await refreshUserState();
                } catch (err) {
                    // authMessage() already explains a rate limit in plain words; the
                    // extra hint gives the visitor a route that works right now,
                    // because the Supabase mailer allows only a few signups per hour.
                    showToast('❌ ' + authMessage(err));
                    if (/rate limit|too many requests/i.test(String((err && err.message) || ''))) {
                        const hint = document.getElementById('signUpRateHint');
                        if (hint) hint.style.display = 'block';
                    }
                } finally {
                    btn.disabled = false;
                    btn.textContent = 'Create Account';
                }
            };
        }

        // Profile Edit Handler
        if (profileEditForm) {
            profileEditForm.onsubmit = async (e) => {
                e.preventDefault();
                const title = document.getElementById('editProfileTitle').value.trim();
                const location = document.getElementById('editProfileLocation').value.trim();
                const rate = parseFloat(document.getElementById('editProfileRate').value) || 0;
                const skillsRaw = document.getElementById('editProfileSkills').value;
                const bio = document.getElementById('editProfileBio').value.trim();
                const emailToggle = document.getElementById('editProfileEmailNotifications');
                const btn = document.getElementById('btnSaveProfile');

                if (!window.GahonshDB || !window.GahonshDB.Profiles) {
                    showToast('❌ Marketplace service not ready. Please try again shortly.');
                    return;
                }

                const skills = skillsRaw
                    .split(',')
                    .map(s => s.trim())
                    .filter(s => s.length > 0);

                try {
                    btn.disabled = true;
                    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';

                    const updates = { title, location, hourly_rate: rate, skills, bio };
                    const profile = window.GahonshAuthUI.getCurrentUser()?.profile || _currentUser?.profile || {};
                    const role = profile.role;
                    if (role === 'client') {
                        const companyValues = {
                            company_name: document.getElementById('editCompanyName')?.value.trim() || '',
                            company_industry: document.getElementById('editCompanyIndustry')?.value.trim() || '',
                            company_size: document.getElementById('editCompanySize')?.value || '',
                            company_website: document.getElementById('editCompanyWebsite')?.value.trim() || '',
                            company_description: document.getElementById('editCompanyDescription')?.value.trim() || ''
                        };
                        // Send the block when the project knows the columns (so
                        // clearing works) or when the client actually typed a
                        // value. A project without the migration must still save
                        // the rest of the profile.
                        if (Object.prototype.hasOwnProperty.call(profile, 'company_name')
                            || Object.values(companyValues).some(Boolean)) {
                            Object.assign(updates, companyValues);
                        }
                    }
                    // Only send the preference when it changed: a project that
                    // has not run the email migration must still save the rest
                    // of the profile, and an unchanged flag is not news.
                    // Without a known starting value the box is just its
                    // default, so sending it could silently undo an opt-out.
                    if (emailToggle && emailToggle.dataset.initial !== undefined
                        && String(emailToggle.checked) !== emailToggle.dataset.initial) {
                        updates.email_notifications = emailToggle.checked;
                    }
                    // Send the link only when it changed, so a project that has
                    // not run the portfolio migration still saves the rest.
                    const portfolioInput = document.getElementById('editProfilePortfolio');
                    if (portfolioInput && portfolioInput.dataset.initial !== undefined
                        && portfolioInput.value.trim() !== portfolioInput.dataset.initial) {
                        updates.portfolio_url = portfolioInput.value.trim();
                    }
                    await window.GahonshDB.Profiles.updateMyProfile(updates);
                    const visibilitySelect = document.getElementById('editProfileVisibility');
                    const visibilityGroup = document.getElementById('profileVisibilityGroup');
                    if (role === 'freelancer' && visibilitySelect && visibilityGroup
                        && visibilityGroup.style.display !== 'none'
                        && visibilitySelect.dataset.initial !== visibilitySelect.value) {
                        await window.GahonshDB.Profiles.setProfileVisibility(visibilitySelect.value);
                    }

                    showToast('✅ Profile updated successfully!');
                    profileBackdrop.classList.remove('active');
                    await refreshUserState();
                    
                    if (window.initDashboard) {
                        window.initDashboard();
                    }
                } catch (err) {
                    showToast(`❌ Error: ${err.message || 'Failed to update profile'}`);
                } finally {
                    btn.disabled = false;
                    btn.textContent = 'Save Profile Changes';
                }
            };
        }

        // Resume upload / view / remove (freelancers only)
        const btnUploadResume = document.getElementById('btnUploadResume');
        const btnViewResume = document.getElementById('btnViewResume');
        const btnRemoveResume = document.getElementById('btnRemoveResume');
        const resumeInput = document.getElementById('editProfileResume');

        if (btnUploadResume && resumeInput) {
            btnUploadResume.onclick = async () => {
                const file = resumeInput.files && resumeInput.files[0];
                if (!file) {
                    showToast('Please choose a PDF file first.');
                    return;
                }
                const original = btnUploadResume.innerHTML;
                btnUploadResume.disabled = true;
                btnUploadResume.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Uploading...';
                try {
                    if (!window.GahonshDB?.Profiles?.uploadResume) {
                        throw new Error('Marketplace service is not ready. Please try again shortly.');
                    }
                    const updated = await window.GahonshDB.Profiles.uploadResume(file);
                    resumeInput.value = '';
                    renderResumeState(updated || await window.GahonshDB.Profiles.getMyProfile());
                    showToast('✅ Resume uploaded. Clients can now view it from your talent profile.');
                } catch (err) {
                    showToast('❌ ' + (err.message || 'Resume upload failed.'));
                } finally {
                    btnUploadResume.disabled = false;
                    btnUploadResume.innerHTML = original;
                }
            };
        }

        if (btnViewResume) {
            btnViewResume.onclick = async () => {
                const uid = currentUserId();
                if (!uid || !window.GahonshDB?.Profiles?.getResume) return;
                // Open the tab before awaiting so the async signed-URL fetch
                // is not blocked as a popup.
                const popup = window.open('', '_blank');
                try {
                    const resume = await window.GahonshDB.Profiles.getResume(uid);
                    if (!resume || !resume.url) {
                        if (popup) popup.close();
                        showToast('No resume has been uploaded yet.');
                        return;
                    }
                    if (popup) popup.location.href = resume.url;
                    else window.open(resume.url, '_blank', 'noopener');
                    if (typeof resume.revoke === 'function') {
                        setTimeout(resume.revoke, 60000);
                    }
                } catch (err) {
                    if (popup) popup.close();
                    showToast('❌ ' + (err.message || 'Could not open the resume.'));
                }
            };
        }

        if (btnRemoveResume) {
            btnRemoveResume.onclick = async () => {
                if (!window.GahonshDB?.Profiles?.removeResume) return;
                if (!confirm('Remove your resume? Clients will no longer see it.')) return;
                btnRemoveResume.disabled = true;
                try {
                    await window.GahonshDB.Profiles.removeResume();
                    renderResumeState({ resume_name: null });
                    showToast('Resume removed.');
                } catch (err) {
                    showToast('❌ ' + (err.message || 'Could not remove the resume.'));
                    btnRemoveResume.disabled = false;
                }
            };
        }

        // Supabase Config Form Handler
        const cfgForm = document.getElementById('supabaseConfigForm');
        if (cfgForm) {
            cfgForm.onsubmit = (e) => {
                e.preventDefault();
                const url = document.getElementById('cfgUrl').value.trim();
                const key = document.getElementById('cfgAnonKey').value.trim();
                if (window.saveSupabaseConfig(url, key)) {
                    showToast('✅ Supabase configured successfully! Reloading...');
                }
            };
        }
    }

    // ========================================================================
    // 3. UI HELPERS & STATE MANAGEMENT
    // ========================================================================
    function showLoginSuccess(user) {
        return new Promise((resolve) => {
            const existing = document.getElementById('gahonsh-login-success');
            if (existing) existing.remove();
            const name = String(user?.profile?.full_name || 'there');
            const overlay = document.createElement('div');
            overlay.id = 'gahonsh-login-success';
            overlay.setAttribute('role', 'dialog');
            overlay.setAttribute('aria-modal', 'true');
            overlay.setAttribute('aria-labelledby', 'gahonsh-login-success-title');
            overlay.style.cssText = 'position:fixed;inset:0;z-index:1000000;background:rgba(255,255,255,.98);display:flex;align-items:center;justify-content:center;padding:24px;font-family:inherit;';
            const card = document.createElement('div');
            card.style.cssText = 'width:min(100%,520px);text-align:center;background:#fff;color:#102033;border:1px solid #e5eaf0;border-radius:22px;padding:44px 30px;box-shadow:0 24px 70px rgba(15,23,42,.16);';
            const icon = document.createElement('div');
            icon.textContent = '✓';
            icon.style.cssText = 'width:76px;height:76px;margin:0 auto 22px;border-radius:50%;display:grid;place-items:center;background:#dcfce7;color:#15803d;font-size:42px;font-weight:800;';
            const title = document.createElement('h2');
            title.id = 'gahonsh-login-success-title';
            title.textContent = 'Welcome back, ' + name + '!';
            title.style.cssText = 'margin:0 0 12px;font-size:clamp(24px,5vw,32px);color:#102033;';
            const message = document.createElement('p');
            message.textContent = 'You have successfully signed in to GAHONSH Freelancing.';
            message.style.cssText = 'margin:0 0 28px;color:#526174;line-height:1.6;';
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = 'Continue';
            button.style.cssText = 'min-width:180px;padding:14px 24px;border:0;border-radius:10px;background:#0f766e;color:#fff;font-weight:700;font-size:16px;cursor:pointer;';
            button.addEventListener('click', () => { overlay.remove(); resolve(); }, { once: true });
            card.append(icon, title, message, button);
            overlay.appendChild(card);
            document.body.appendChild(overlay);
            button.focus();
        });
    }

    function showToast(message) {
        const toast = document.createElement('div');
        toast.className = 'gahonsh-toast';
        // Message text comes from user input and server errors, so it is set as
        // text content rather than interpolated into innerHTML.
        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-circle-info';
        icon.style.color = '#00ffcc';
        const span = document.createElement('span');
        span.textContent = String(message == null ? '' : message);
        toast.appendChild(icon);
        toast.appendChild(span);
        document.body.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transition = 'opacity 0.4s';
            setTimeout(() => toast.remove(), 400);
        }, 4000);
    }

    function openAuthModal(defaultTab = 'signin') {
        const backdrop = document.getElementById('authModalBackdrop');
        if (!backdrop) return;
        if (defaultTab === 'signup') {
            document.getElementById('tabSignUp')?.click();
        } else {
            document.getElementById('tabSignIn')?.click();
        }
        backdrop.classList.add('active');
    }

    function openConfigModal() {
        const backdrop = document.getElementById('configModalBackdrop');
        if (!backdrop) return;
        document.getElementById('cfgUrl').value = window.GAHONSH_CONFIG?.SUPABASE_URL || '';
        document.getElementById('cfgAnonKey').value = window.GAHONSH_CONFIG?.SUPABASE_ANON_KEY || '';
        backdrop.classList.add('active');
    }

    // Verification is decided by a person, so the editor shows the state of the
    // request rather than promising an instant badge.
    // A project created before the verification migration answers PGRST205 /
    // PGRST202. Saying "not requested yet" there would invite a click that
    // cannot work, so the panel states the deployment gap instead.
    function verificationUnavailable(err) {
        return /PGRST205|PGRST202|schema cache|could not find the table|does not exist/i
            .test(String((err && err.message) || err || ''));
    }

    async function renderVerificationState(profile) {
        const text = document.getElementById('verificationStatusText');
        const row = document.getElementById('verificationRequestRow');
        const ask = document.getElementById('btnRequestVerification');
        const cancel = document.getElementById('btnCancelVerification');
        if (!text || !row || !ask || !cancel) return;

        const setState = (message, canAsk, canCancel, pendingId) => {
            text.textContent = message;
            row.style.display = canAsk ? 'flex' : 'none';
            ask.style.display = canAsk ? 'inline-flex' : 'none';
            cancel.style.display = canCancel ? 'inline-flex' : 'none';
            cancel.dataset.requestId = pendingId || '';
        };

        if (profile && profile.is_verified) {
            setState('Verified. The badge shows on your profile and in the talent directory.', false, false, '');
            return;
        }

        let requests = [];
        try {
            if (window.GahonshDB?.Verification?.mine) requests = await window.GahonshDB.Verification.mine();
        } catch (err) {
            console.warn('[verification] could not read requests:', err);
            if (verificationUnavailable(err)) {
                setState('Verification is not set up on this site yet. The owner needs to apply the database migration (docs/SETUP.md).', false, false, '');
                return;
            }
        }

        const pending = requests.find((r) => r.status === 'pending');
        if (pending) {
            const when = pending.created_at ? new Date(pending.created_at).toLocaleDateString() : 'recently';
            setState('Request sent on ' + when + '. We review these by hand, usually within a few days.', false, true, pending.id);
            return;
        }

        const lastRejected = requests.find((r) => r.status === 'rejected');
        const reason = lastRejected && lastRejected.decision_note
            ? ' Last time: ' + lastRejected.decision_note
            : '';
        setState('Not verified yet. Ask for a review and we will confirm your details by hand.' + reason, true, false, '');
    }

    async function requestVerification() {
        const button = document.getElementById('btnRequestVerification');
        const method = document.getElementById('verificationMethod')?.value || 'video_call';
        const reference = document.getElementById('verificationReference')?.value || '';
        if (button) button.disabled = true;
        try {
            if (!window.GahonshDB?.Verification?.request) throw new Error('Marketplace service is unavailable.');
            await window.GahonshDB.Verification.request({ method, reference: reference || null });
            showToast('Verification requested. We will review it shortly.');
            const profile = await window.GahonshDB.Profiles.getMyProfile();
            wireVerificationButtons();
        await renderVerificationState(profile);
        } catch (err) {
            if (verificationUnavailable(err)) {
                const text = document.getElementById('verificationStatusText');
                if (text) text.textContent = 'Verification is not set up on this site yet. The owner needs to apply the database migration (docs/SETUP.md).';
                showToast('Verification is not available yet on this site.');
            } else {
                showToast('Could not send the request: ' + (err.message || 'please try again.'));
            }
        } finally {
            if (button) button.disabled = false;
        }
    }

    async function cancelVerification() {
        const button = document.getElementById('btnCancelVerification');
        const id = button?.dataset.requestId;
        if (!id) return;
        button.disabled = true;
        try {
            await window.GahonshDB.Verification.cancel(id);
            showToast('Request withdrawn.');
            const profile = await window.GahonshDB.Profiles.getMyProfile();
            await renderVerificationState(profile);
        } catch (err) {
            showToast(verificationUnavailable(err)
                ? 'Verification is not set up on this site yet.'
                : 'Could not withdraw the request: ' + (err.message || 'please try again.'));
        } finally {
            button.disabled = false;
        }
    }

    async function openProfileModal() {
        const backdrop = document.getElementById('profileEditModalBackdrop');
        if (!backdrop) return;

        let profile = null;
        try {
            if (window.GahonshDB?.Profiles?.getMyProfile) {
                profile = await window.GahonshDB.Profiles.getMyProfile();
                if (profile) {
                    document.getElementById('editProfileTitle').value = profile.title || '';
                    document.getElementById('editProfileLocation').value = profile.location || '';
                    document.getElementById('editProfileRate').value = profile.hourly_rate || 0;
                    document.getElementById('editProfileSkills').value = Array.isArray(profile.skills) ? profile.skills.join(', ') : '';
                    document.getElementById('editProfileBio').value = profile.bio || '';
                    const visibilityGroup = document.getElementById('profileVisibilityGroup');
                    const visibilitySelect = document.getElementById('editProfileVisibility');
                    if (visibilityGroup && visibilitySelect) {
                        visibilityGroup.style.display = profile.role === 'freelancer' ? 'block' : 'none';
                        visibilitySelect.value = ['public', 'members_only', 'private'].includes(profile.profile_visibility)
                            ? profile.profile_visibility : 'public';
                        visibilitySelect.dataset.initial = visibilitySelect.value;
                    }
                    const portfolioInput = document.getElementById('editProfilePortfolio');
                    if (portfolioInput) {
                        portfolioInput.value = profile.portfolio_url || '';
                        portfolioInput.dataset.initial = portfolioInput.value;
                    }
                    const emailToggle = document.getElementById('editProfileEmailNotifications');
                    if (emailToggle) {
                        emailToggle.checked = profile.email_notifications !== false;
                        emailToggle.dataset.initial = String(emailToggle.checked);
                    }
                    const companyValues = {
                        editCompanyName: profile.company_name || '',
                        editCompanyIndustry: profile.company_industry || '',
                        editCompanySize: profile.company_size || '',
                        editCompanyWebsite: profile.company_website || '',
                        editCompanyDescription: profile.company_description || ''
                    };
                    Object.entries(companyValues).forEach(([id, value]) => {
                        const field = document.getElementById(id);
                        if (field) field.value = value;
                    });
                }
            }
        } catch (err) {
            console.warn('[openProfileModal]', err);
        }

        await renderVerificationState(profile);

        // Resume upload and portfolio samples are freelancer-only capabilities.
        const role = (profile && profile.role) || _currentUser?.profile?.role;
        const resumeGroup = document.getElementById('resumeFieldGroup');
        if (resumeGroup) resumeGroup.style.display = role === 'freelancer' ? 'block' : 'none';
        const clientFields = document.getElementById('clientBusinessFields');
        if (clientFields) clientFields.style.display = role === 'client' ? 'block' : 'none';
        const portfolioGroup = document.getElementById('portfolioItemsGroup');
        if (portfolioGroup) portfolioGroup.style.display = role === 'freelancer' ? 'block' : 'none';
        if (role === 'freelancer') {
            renderResumeState(profile || _currentUser?.profile || null);
            wirePortfolioControls();
            loadPortfolioItems();
        }

        backdrop.classList.add('active');
    }

    function wirePortfolioControls() {
        const addButton = document.getElementById('btnAddPortfolioItem');
        if (addButton) addButton.onclick = addPortfolioItem;
        const list = document.getElementById('portfolioItemsList');
        if (list) {
            list.onclick = async (event) => {
                const button = event.target.closest && event.target.closest('[data-remove-portfolio]');
                if (!button) return;
                if (!window.confirm('Remove this work sample from your portfolio?')) return;
                button.disabled = true;
                try {
                    await window.GahonshDB.Portfolio.remove(button.dataset.removePortfolio);
                    showToast('Work sample removed.');
                    await loadPortfolioItems();
                } catch (err) {
                    showToast('❌ ' + ((err && err.message) || 'Could not remove the work sample.'));
                    button.disabled = false;
                }
            };
        }
    }

    function renderPortfolioItems(items) {
        const list = document.getElementById('portfolioItemsList');
        const hint = document.getElementById('portfolioItemsHint');
        if (!list) return;
        if (!items.length) {
            if (hint) hint.textContent = 'No work samples yet. Add a named project below.';
            list.innerHTML = '';
            return;
        }
        if (hint) hint.textContent = 'Shown on your Work Passport. A client can open each project from your record.';
        list.innerHTML = items.map((item) => {
            const link = /^https?:\/\/[^\s]+$/i.test(String(item.project_url || ''))
                ? `<a href="${esc(item.project_url)}" target="_blank" rel="noopener noreferrer">Open project</a>`
                : '';
            return `<div class="gahonsh-portfolio-item">
                <strong>${esc(item.title)}</strong>
                <p>${esc(item.description)}</p>
                ${link}
                <button type="button" class="gahonsh-portfolio-remove" data-remove-portfolio="${esc(item.id)}">Remove</button>
            </div>`;
        }).join('');
    }

    async function loadPortfolioItems() {
        const list = document.getElementById('portfolioItemsList');
        const hint = document.getElementById('portfolioItemsHint');
        if (!list || !window.GahonshDB?.Portfolio?.listMine) return;
        if (hint) hint.textContent = 'Loading your work samples...';
        try {
            renderPortfolioItems(await window.GahonshDB.Portfolio.listMine());
        } catch (err) {
            const message = String((err && err.message) || err);
            if (hint) {
                hint.textContent = /could not find the table|schema cache|does not exist|PGRST205/i.test(message)
                    ? 'Work samples are not set up on this site yet. The owner needs to apply the database migration.'
                    : 'Could not load your work samples: ' + message;
            }
        }
    }

    async function addPortfolioItem() {
        const button = document.getElementById('btnAddPortfolioItem');
        const title = document.getElementById('portfolioTitle')?.value.trim() || '';
        const description = document.getElementById('portfolioDescription')?.value.trim() || '';
        const projectUrl = document.getElementById('portfolioProjectUrl')?.value.trim() || '';
        const imageUrl = document.getElementById('portfolioImageUrl')?.value.trim() || '';
        const skills = (document.getElementById('portfolioSkills')?.value || '')
            .split(',').map((s) => s.trim()).filter(Boolean);
        if (button) button.disabled = true;
        try {
            if (!window.GahonshDB?.Portfolio?.add) throw new Error('Marketplace service is unavailable.');
            await window.GahonshDB.Portfolio.add({
                title,
                description,
                project_url: projectUrl || null,
                image_url: imageUrl || null,
                skills
            });
            ['portfolioTitle', 'portfolioDescription', 'portfolioProjectUrl', 'portfolioImageUrl', 'portfolioSkills']
                .forEach((id) => { const field = document.getElementById(id); if (field) field.value = ''; });
            showToast('Work sample added to your passport.');
            await loadPortfolioItems();
        } catch (err) {
            showToast('❌ ' + ((err && err.message) || 'Could not add the work sample.'));
        } finally {
            if (button) button.disabled = false;
        }
    }

    async function refreshUserState() {
        try {
            if (window.GahonshDB?.Auth?.getCurrentUser) {
                _currentUser = await window.GahonshDB.Auth.getCurrentUser();
            } else {
                _currentUser = null;
            }
        } catch (err) {
            console.warn('[refreshUserState]', err);
            _currentUser = null;
        }

        updateHeaderNav(_currentUser);
    }

    function updateHeaderNav(user) {
        if (window.__GAHONSH_STUDIO_PREVIEW__) return;
        // 1. Update Desktop Navigation
        const nav = document.querySelector('header nav');
        if (nav) {
            const existingAuth = document.getElementById('nav-auth-container');
            if (existingAuth) existingAuth.remove();

            const authWrapper = document.createElement('div');
            authWrapper.id = 'nav-auth-container';
            authWrapper.style.display = 'inline-flex';
            authWrapper.style.alignItems = 'center';
            authWrapper.style.gap = '12px';
            authWrapper.style.marginLeft = '15px';

            if (user) {
                const role = user.profile?.role || 'freelancer';
                const name = esc(user.profile?.full_name || 'Member');
                const roleIcon = role === 'client' ? 'fa-briefcase' : (role === 'admin' ? 'fa-shield-halved' : 'fa-laptop-code');

                authWrapper.innerHTML = `
                    <a href="marketplace-dashboard.html" class="user-auth-badge" title="Go to Marketplace Portal">
                        <i class="fa-solid ${roleIcon}"></i> ${name} (${role.toUpperCase()})
                    </a>
                    <button id="btnNavSignOut" style="background:none; border:1px solid rgba(255,255,255,0.2); color:#8a99ad; padding:6px 12px; border-radius:6px; font-size:0.8rem; cursor:pointer;" title="Sign Out">
                        <i class="fa-solid fa-arrow-right-from-bracket"></i>
                    </button>
                `;

                nav.appendChild(authWrapper);

                const btnSignOut = document.getElementById('btnNavSignOut');
                if (btnSignOut) {
                    btnSignOut.onclick = async () => {
                        if (window.GahonshDB?.Auth?.signOut) {
                            await window.GahonshDB.Auth.signOut();
                        }
                        showToast('Signed out successfully.');
                        refreshUserState();
                    };
                }
            } else {
                authWrapper.innerHTML = `
                    <button id="btnNavSignIn" style="background:linear-gradient(135deg, #00ffcc 0%, #0077ff 100%); color:#070c19; border:none; padding:7px 16px; border-radius:8px; font-size:0.85rem; font-weight:700; cursor:pointer;">
                        <i class="fa-solid fa-user"></i> Sign In / Join
                    </button>
                `;
                nav.appendChild(authWrapper);

                const btnNavSignIn = document.getElementById('btnNavSignIn');
                if (btnNavSignIn) {
                    btnNavSignIn.onclick = () => openAuthModal('signin');
                }
            }
        }

        // 2. Update Mobile Menu Drawer if present
        const mobileMenu = document.getElementById('mobile-menu-container') || document.querySelector('.mobile-nav-menu');
        if (mobileMenu) {
            const existingMobileAuth = document.getElementById('mobile-auth-container');
            if (existingMobileAuth) existingMobileAuth.remove();

            const mobileAuthWrapper = document.createElement('div');
            mobileAuthWrapper.id = 'mobile-auth-container';
            mobileAuthWrapper.style.marginTop = '15px';
            mobileAuthWrapper.style.paddingTop = '15px';
            mobileAuthWrapper.style.borderTop = '1px solid rgba(255,255,255,0.1)';

            if (user) {
                const role = user.profile?.role || 'freelancer';
                const name = user.profile?.full_name || 'Member';
                mobileAuthWrapper.innerHTML = `
                    <div style="font-size:0.85rem; color:#00ffcc; margin-bottom:10px; font-weight:600;">
                        <i class="fa-solid fa-user-check"></i> ${name} (${role.toUpperCase()})
                    </div>
                    <button id="btnMobileSignOut" style="width:100%; min-height:48px; display:flex; align-items:center; justify-content:center; gap:8px; background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.3); color:#ef4444; padding:12px 18px; border-radius:10px; font-size:0.95rem; cursor:pointer; font-weight:600; touch-action:manipulation;">
                        <i class="fa-solid fa-arrow-right-from-bracket"></i> Sign Out
                    </button>
                `;
                mobileMenu.appendChild(mobileAuthWrapper);

                const btnMobSignOut = document.getElementById('btnMobileSignOut');
                if (btnMobSignOut) {
                    btnMobSignOut.onclick = async () => {
                        if (window.GahonshDB?.Auth?.signOut) {
                            await window.GahonshDB.Auth.signOut();
                        }
                        showToast('Signed out successfully.');
                        refreshUserState();
                    };
                }
            } else {
                mobileAuthWrapper.innerHTML = `
                    <button id="btnMobileSignIn" style="width:100%; min-height:48px; display:flex; align-items:center; justify-content:center; gap:8px; background:linear-gradient(135deg, #00ffcc 0%, #0077ff 100%); color:#070c19; border:none; padding:12px 18px; border-radius:10px; font-size:0.95rem; font-weight:700; cursor:pointer; touch-action:manipulation;">
                        <i class="fa-solid fa-user"></i> Sign In / Join Gahonsh
                    </button>
                `;
                mobileMenu.appendChild(mobileAuthWrapper);

                const btnMobSignIn = document.getElementById('btnMobileSignIn');
                if (btnMobSignIn) {
                    btnMobSignIn.onclick = () => openAuthModal('signin');
                }
            }
        }
    }

    function checkConfigBanner() {
        // The local marketplace engine keeps the site usable without Supabase,
        // so this banner only appears when neither backend nor fallback exists.
        const marketplaceReady = typeof window.isMarketplaceReady === 'function' ? window.isMarketplaceReady() : false;
        if (!marketplaceReady && !document.getElementById('cfgNoticeBanner')) {
            const banner = document.createElement('div');
            banner.id = 'cfgNoticeBanner';
            banner.className = 'config-banner-notice';
            banner.innerHTML = `
                <span><i class="fa-solid fa-triangle-exclamation" style="color:#00ffcc;"></i> <strong>Marketplace Unavailable:</strong> Connect a Supabase project to activate live Auth, Job Posting &amp; Bidding.</span>
                <button class="config-banner-btn" id="btnOpenConfigNotice">Connect Database</button>
            `;
            document.body.prepend(banner);

            const btnNotice = document.getElementById('btnOpenConfigNotice');
            if (btnNotice) {
                btnNotice.onclick = openConfigModal;
            }
        }
    }

    // Initialize on DOM Ready
    function init() {
        if (window.__GAHONSH_STUDIO_PREVIEW__) return;
        injectStylesAndDOM();
        checkConfigBanner();
        refreshUserState();

        // Listen to auth events safely
        if (window.GahonshDB?.Auth?.onAuthStateChange) {
            window.GahonshDB.Auth.onAuthStateChange((event, session, user) => {
                _currentUser = user || null;
                updateHeaderNav(_currentUser);
                window.dispatchEvent(new CustomEvent('gahonsh:auth-state-changed', {
                    detail: { event, user: _currentUser }
                }));
                if (typeof window.initDashboard === 'function') {
                    window.initDashboard();
                }
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    /**
     * Returns the current authenticated user. If the cached state has not been
     * loaded yet (e.g. a page script runs before refreshUserState completes),
     * this awaits a fresh refresh so consumers always get the resolved user.
     */
    async function ensureCurrentUser() {
        if (!_currentUser && window.GahonshDB?.Auth?.getCurrentUser) {
            await refreshUserState();
        }
        return _currentUser;
    }

    window.GahonshAuthUI = {
        openAuthModal,
        openConfigModal,
        openProfileModal,
        showToast,
        refreshUserState,
        getCurrentUser: () => _currentUser,
        ensureCurrentUser
    };
})();
