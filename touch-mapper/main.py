"""Touch Mapper: standalone Decky plugin exposing the Freedom Touch backend.

Batch 1 of extracting Freedom Touch out of Freedom Control (armada-control).
The touch runtime under ``py_modules/freedom_touch`` and the controller in
``py_modules/touch_mapper/controller.py`` are copied verbatim from
armada-control; this module owns only the plugin lifecycle and the RPC surface
the frontend will call.

Still owned by Freedom Control and intentionally not wired here yet: the
canonical edge-swipe switches and the swipe-policy sync.  Until batch 2 lands,
startup keeps the edge-swipe policy off; a previously enabled touch layout is
still resumed from this plugin's own settings file.
"""

import asyncio
import logging
import os
import sys

PLUGIN_ROOT = os.path.dirname(os.path.abspath(__file__))
if PLUGIN_ROOT not in sys.path:
    sys.path.insert(0, PLUGIN_ROOT)

from py_modules.touch_mapper.controller import TouchController  # noqa: E402

logger = logging.getLogger("touch-mapper")


class Plugin:
    def __init__(self):
        self._touch = TouchController()

    async def _main(self):
        try:
            # The edge-swipe switches live in Freedom Control during the
            # extraction, so start with that policy off instead of reading a
            # preference this plugin does not own yet.  An enabled saved
            # layout is still resumed by TouchController.startup().
            await self._touch.startup(False, False)
        except Exception:
            logger.exception("Failed to load the touch controller state")

    async def _unload(self):
        try:
            await self._touch.shutdown()
        except Exception:
            logger.exception("Failed to stop the touch controller")

    async def _uninstall(self):
        await self._unload()

    # Touch page RPC surface: same names as Freedom Control so the frontend
    # can move over without a protocol change.
    async def get_touch_state(self):
        return await self._touch.get_state()

    async def set_touch_settings(self, settings):
        return await self._touch.set_settings(settings)

    async def update_touch_options(self, patch):
        return await self._touch.update_options(patch)

    async def select_touch_preset(self, preset_id):
        return await self._touch.select_preset(preset_id)

    async def save_touch_preset(
        self,
        name,
        layout,
        scale,
        overwrite_id=None,
        dpad_mode=None,
        base_preset_id=None,
    ):
        return await self._touch.save_preset(
            name, layout, scale, overwrite_id, dpad_mode, base_preset_id
        )

    async def delete_touch_preset(self, preset_id):
        return await self._touch.delete_preset(preset_id)

    async def reset_touch_layout(self):
        return await self._touch.reset_layout()

    async def touch_heartbeat(self, appid=None):
        try:
            return await self._touch.heartbeat(appid)
        except Exception:
            logger.exception("touch_heartbeat failed appid=%r", appid)
            raise

    async def preview_touch_haptics(self):
        return await self._touch.preview_haptics()

    async def get_installed_games(self):
        try:
            return await self._touch.get_installed_games()
        except Exception:
            logger.exception("get_installed_games failed")
            return []

    async def set_app_enabled(self, appid, enabled):
        try:
            return await self._touch.set_app_enabled(appid, enabled)
        except Exception:
            logger.exception(
                "set_app_enabled failed appid=%r enabled=%r", appid, enabled
            )
            raise

    async def set_touch_controls_visible(self, visible):
        return await self._touch.set_controls_visible(visible)

    async def set_touch_editing(self, editing):
        return await self._touch.set_editing(editing)

    # Future hook for batch 2: the canonical switches stay in Freedom Control
    # until then, so nothing calls this yet.
    async def sync_touch_swipe_policy(self, enabled, in_game):
        return await self._touch.sync_swipe_policy(enabled, in_game)
