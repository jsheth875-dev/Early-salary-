"""
Backend tests for Admin Panel Settings - Fee Slabs and Platform Settings
Tests: GET platform settings, add/remove slabs, employer-specific settings
"""
import pytest
import requests
import os
import uuid

BASE_URL = os.environ.get('EXPO_PUBLIC_BACKEND_URL', 'https://hr-dashboard-156.preview.emergentagent.com')

class TestAdminPlatformSettings:
    """Test Admin Panel Platform Settings API endpoints"""
    
    # Test employer ID for employer-specific tests
    EMPLOYER_ID = "80d477ef-578a-4d18-a05b-130571bc187f"
    
    def test_get_global_platform_settings(self):
        """GET /api/admin/platform-settings - should return fee_slabs array"""
        response = requests.get(f"{BASE_URL}/api/admin/platform-settings")
        
        assert response.status_code == 200
        data = response.json()
        
        # Verify success and settings exist
        assert data.get("success") is True
        assert "settings" in data
        
        settings = data["settings"]
        
        # Verify fee_slabs is an array with at least one slab
        assert "fee_slabs" in settings
        assert isinstance(settings["fee_slabs"], list)
        assert len(settings["fee_slabs"]) >= 3, "Should have at least 3 default fee slabs"
        
        # Verify each slab has required fields
        for slab in settings["fee_slabs"]:
            assert "min_amount" in slab
            assert "max_amount" in slab
            assert "fee" in slab
            
        # Verify other settings fields exist
        assert "max_salary_percentage" in settings
        assert "max_withdrawals_per_month" in settings
        assert "min_early_salary_amount" in settings
        assert "max_early_salary_amount" in settings
        
        print(f"✓ Global settings returned with {len(settings['fee_slabs'])} fee slabs")
    
    def test_add_fee_slab_global(self):
        """POST /api/admin/platform-settings/add-slab - add slab to global settings"""
        # Generate unique test slab values
        test_slab = {
            "min_amount": 500001,
            "max_amount": 600000,
            "fee": 2499
        }
        
        response = requests.post(
            f"{BASE_URL}/api/admin/platform-settings/add-slab",
            json=test_slab
        )
        
        assert response.status_code == 200
        data = response.json()
        
        assert data.get("success") is True
        assert data.get("message") == "Fee slab added"
        assert "fee_slabs" in data
        
        # Verify the new slab exists in the returned list
        slabs = data["fee_slabs"]
        found = any(
            s["min_amount"] == test_slab["min_amount"] and 
            s["max_amount"] == test_slab["max_amount"] and 
            s["fee"] == test_slab["fee"]
            for s in slabs
        )
        assert found, "New slab should be in the returned fee_slabs list"
        
        print(f"✓ Added new global slab: {test_slab}")
        
        # Verify persistence by fetching settings again
        verify_response = requests.get(f"{BASE_URL}/api/admin/platform-settings")
        assert verify_response.status_code == 200
        verify_data = verify_response.json()
        
        verify_slabs = verify_data["settings"]["fee_slabs"]
        found_after_fetch = any(
            s["min_amount"] == test_slab["min_amount"] and 
            s["max_amount"] == test_slab["max_amount"] and 
            s["fee"] == test_slab["fee"]
            for s in verify_slabs
        )
        assert found_after_fetch, "New slab should persist and be returned on GET"
        
        print("✓ Verified slab persisted correctly")
    
    def test_remove_fee_slab_global(self):
        """DELETE /api/admin/platform-settings/remove-slab/{index} - remove slab"""
        # First get current slabs
        get_response = requests.get(f"{BASE_URL}/api/admin/platform-settings")
        assert get_response.status_code == 200
        initial_slabs = get_response.json()["settings"]["fee_slabs"]
        initial_count = len(initial_slabs)
        
        # Remove the last slab (safest choice)
        index_to_remove = initial_count - 1
        
        response = requests.delete(
            f"{BASE_URL}/api/admin/platform-settings/remove-slab/{index_to_remove}"
        )
        
        assert response.status_code == 200
        data = response.json()
        
        assert data.get("success") is True
        assert data.get("message") == "Fee slab removed"
        assert "fee_slabs" in data
        
        # Verify one slab was removed
        assert len(data["fee_slabs"]) == initial_count - 1
        
        print(f"✓ Removed slab at index {index_to_remove}, now have {len(data['fee_slabs'])} slabs")
    
    def test_get_employer_specific_settings(self):
        """GET /api/admin/platform-settings?employer_id=X - get employer-specific settings"""
        response = requests.get(
            f"{BASE_URL}/api/admin/platform-settings",
            params={"employer_id": self.EMPLOYER_ID}
        )
        
        assert response.status_code == 200
        data = response.json()
        
        assert data.get("success") is True
        assert "settings" in data
        
        settings = data["settings"]
        assert "fee_slabs" in settings
        assert isinstance(settings["fee_slabs"], list)
        
        print(f"✓ Employer-specific settings returned with {len(settings['fee_slabs'])} fee slabs")
    
    def test_add_fee_slab_employer_specific(self):
        """POST /api/admin/platform-settings/add-slab?employer_id=X - add employer-specific slab"""
        test_slab = {
            "min_amount": 700001,
            "max_amount": 800000,
            "fee": 2999
        }
        
        response = requests.post(
            f"{BASE_URL}/api/admin/platform-settings/add-slab",
            params={"employer_id": self.EMPLOYER_ID},
            json=test_slab
        )
        
        assert response.status_code == 200
        data = response.json()
        
        assert data.get("success") is True
        assert data.get("message") == "Fee slab added"
        
        # Verify slab exists in response
        slabs = data["fee_slabs"]
        found = any(
            s["min_amount"] == test_slab["min_amount"] and 
            s["max_amount"] == test_slab["max_amount"] and 
            s["fee"] == test_slab["fee"]
            for s in slabs
        )
        assert found, "New slab should be in the returned fee_slabs list"
        
        print(f"✓ Added employer-specific slab: {test_slab}")
    
    def test_update_platform_settings(self):
        """PUT /api/admin/platform-settings - update settings"""
        update_data = {
            "max_salary_percentage": 55,
            "max_withdrawals_per_month": 3
        }
        
        response = requests.put(
            f"{BASE_URL}/api/admin/platform-settings",
            json=update_data
        )
        
        assert response.status_code == 200
        data = response.json()
        
        assert data.get("success") is True
        settings = data.get("settings", {})
        
        assert settings.get("max_salary_percentage") == 55
        assert settings.get("max_withdrawals_per_month") == 3
        
        print("✓ Platform settings updated successfully")
        
        # Reset to original values
        requests.put(
            f"{BASE_URL}/api/admin/platform-settings",
            json={"max_salary_percentage": 50, "max_withdrawals_per_month": 2}
        )
    
    def test_add_slab_validation_missing_fields(self):
        """POST add-slab with missing fields should return error"""
        invalid_slab = {
            "min_amount": 100000
            # Missing max_amount and fee
        }
        
        response = requests.post(
            f"{BASE_URL}/api/admin/platform-settings/add-slab",
            json=invalid_slab
        )
        
        assert response.status_code == 400
        data = response.json()
        assert "detail" in data
        
        print("✓ Validation error returned for invalid slab")
    
    def test_remove_slab_invalid_index(self):
        """DELETE remove-slab with invalid index should return error"""
        response = requests.delete(
            f"{BASE_URL}/api/admin/platform-settings/remove-slab/999"
        )
        
        assert response.status_code == 400
        data = response.json()
        assert "detail" in data
        
        print("✓ Error returned for invalid slab index")


class TestAdminEmployers:
    """Test Admin Panel Employer API endpoints"""
    
    def test_get_all_employers(self):
        """GET /api/admin/employers - should return list of employers"""
        response = requests.get(f"{BASE_URL}/api/admin/employers")
        
        assert response.status_code == 200
        data = response.json()
        
        assert data.get("success") is True
        assert "employers" in data
        assert isinstance(data["employers"], list)
        
        # If there are employers, verify structure
        if len(data["employers"]) > 0:
            emp = data["employers"][0]
            assert "id" in emp
            assert "name" in emp or "email" in emp
            assert "role" in emp
            assert emp["role"] == "employer"
        
        print(f"✓ Retrieved {len(data['employers'])} employers")
    
    def test_get_employer_data(self):
        """GET /api/admin/employer/{employer_id}/data - get specific employer data"""
        # First get list of employers
        list_response = requests.get(f"{BASE_URL}/api/admin/employers")
        employers = list_response.json().get("employers", [])
        
        if not employers:
            pytest.skip("No employers available for testing")
        
        employer_id = employers[0]["id"]
        
        response = requests.get(f"{BASE_URL}/api/admin/employer/{employer_id}/data")
        
        assert response.status_code == 200
        data = response.json()
        
        assert data.get("success") is True
        assert "employer" in data
        assert "employees" in data
        assert "analytics" in data
        
        print(f"✓ Retrieved employer data for {employer_id}")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
