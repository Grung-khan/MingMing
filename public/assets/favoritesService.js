// ----------------------------------------------------------------
// favoritesService.js — Favorites/bookmarks service
// ----------------------------------------------------------------
// Manages user bookmarks/favorites for questions and content.
// Supports add/remove/toggle operations with local persistence.
//
// Exports: default (favoritesService), favoritesService
// Imports: index.js (logger, storage), idUtils.js (hashToId)
// Used by: SessionSetup.js
// ----------------------------------------------------------------

var defineProperty = Object.defineProperty;

import { logger } from "./logger.js";
import { safeLocalStorage as storage } from "./helpers.js";

import { hashToId } from "./idUtils.js";

import "./vendor.js";

const favoritesService = new class {
    constructor() {
        var key;
        ((obj, prop, value) => {
            prop in obj ? defineProperty(obj, prop, {
                enumerable: !0,
                configurable: !0,
                writable: !0,
                value: value
            }) : obj[prop] = value;
        })(this, "symbol" != typeof (key = "STORAGE_KEY") ? key + "" : key, "mingming_favorite_questions");
    }
    getFavorites() {
        try {
            return storage.getJSON(this.STORAGE_KEY, []);
        } catch (error) {
            return logger.error("Error loading favorites", {
                error: error
            }), [];
        }
    }
    async addFavorite(questionId, questionMeta) {
        try {
            const id = hashToId(questionId), favorites = this.getFavorites();
            if (favorites.some(fav => fav.id === id)) return;
            const favorite = {
                id: id,
                title: questionMeta.title,
                system: questionMeta.system,
                discipline: questionMeta.discipline,
                topic: questionMeta.topic,
                dateAdded: Date.now()
            };
            favorites.push(favorite), storage.setJSON(this.STORAGE_KEY, favorites) || logger.error("Favorite NOT saved (storage rejected the write)", {
                questionId: questionId
            }, "FavoritesService");
        } catch (error) {
            logger.error("Error adding favorite", {
                error: error,
                questionId: questionId
            });
        }
    }
    async removeFavorite(questionId) {
        try {
            const id = hashToId(questionId), updated = this.getFavorites().filter(fav => fav.id !== id);
            storage.setJSON(this.STORAGE_KEY, updated) || logger.error("Favorite removal NOT saved (storage rejected the write)", {
                questionId: questionId
            }, "FavoritesService");
        } catch (error) {
            logger.error("Error removing favorite", {
                error: error,
                questionId: questionId
            });
        }
    }
    isFavorite(questionId) {
        try {
            const id = hashToId(questionId);
            return this.getFavorites().some(fav => fav.id === id);
        } catch (error) {
            return logger.error("Error checking favorite status", {
                error: error,
                questionId: questionId
            }), !1;
        }
    }
    getFavoritesBySystem(system) {
        return this.getFavorites().filter(fav => fav.system === system);
    }
    getFavoritesCount() {
        return this.getFavorites().length;
    }
    clearFavorites() {
        try {
            storage.removeItem(this.STORAGE_KEY) || logger.error("Favorites could not be cleared (storage rejected the delete)", void 0, "FavoritesService");
        } catch (error) {
            logger.error("Error clearing favorites", {
                error: error
            });
        }
    }
};

export { favoritesService as default, favoritesService };
