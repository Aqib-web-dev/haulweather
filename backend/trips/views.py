from rest_framework.decorators import api_view
from rest_framework.response import Response


@api_view(["GET"])
def health(request):
    """Say the app is up. It calls no other service."""
    return Response({"status": "ok"})
