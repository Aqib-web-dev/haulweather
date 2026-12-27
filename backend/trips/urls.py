from django.urls import path

from trips import views

urlpatterns = [
    path("health", views.health),
    path("places", views.PlacesView.as_view()),
    path("routes", views.RoutesView.as_view()),
    path("routes/backups", views.BackupsView.as_view()),
    path("weather", views.WeatherView.as_view()),
    path("heatmap", views.HeatmapView.as_view()),
]
