"""The only layer allowed to call a model.

``core/`` must not import from here.
"""

from agent.llm.client import CHAT, chat_model, complete

__all__ = ["CHAT", "chat_model", "complete"]
